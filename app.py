"""
Flask REST API Backend
Exposes endpoints for audio upload, transcription, segmentation, and analysis.
"""

import os
import uuid
import json
import logging
from pathlib import Path

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from werkzeug.utils import secure_filename

from audio_processor import preprocess_audio, get_audio_metadata
from transcriber import transcribe, load_model
from segmenter import segment_transcript
from summarizer import enrich_segment, generate_topic_name

# ── Configuration ──────────────────────────────────────────────────────────────

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

app = Flask(__name__)
CORS(app)

UPLOAD_FOLDER = Path("uploads")
PROCESSED_FOLDER = Path("processed")
RESULTS_FOLDER = Path("results")

for folder in [UPLOAD_FOLDER, PROCESSED_FOLDER, RESULTS_FOLDER]:
    folder.mkdir(exist_ok=True)

ALLOWED_EXTENSIONS = {"mp3", "wav", "m4a", "ogg", "flac", "mp4"}
MAX_CONTENT_LENGTH = 500 * 1024 * 1024  # 500 MB
app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH

# Lazy-load Whisper model (loaded once on first use)
_whisper_model = None


def get_whisper_model():
    global _whisper_model
    if _whisper_model is None:
        model_size = os.getenv("WHISPER_MODEL", "base")
        logger.info(f"Loading Whisper model: {model_size}")
        _whisper_model = load_model(model_size)
    return _whisper_model


def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


# ── Routes ─────────────────────────────────────────────────────────────────────

@app.route("/api/health", methods=["GET"])
def health():
    """Health check endpoint."""
    return jsonify({"status": "ok", "message": "Podcast Analyzer API is running"})


@app.route("/api/upload", methods=["POST"])
def upload_audio():
    """
    Upload a podcast audio file.
    Returns a job_id for tracking subsequent processing steps.
    """
    if "file" not in request.files:
        return jsonify({"error": "No file provided"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "Empty filename"}), 400

    if not allowed_file(file.filename):
        return jsonify({"error": f"Unsupported format. Allowed: {ALLOWED_EXTENSIONS}"}), 400

    job_id = str(uuid.uuid4())
    filename = secure_filename(file.filename)
    ext = filename.rsplit(".", 1)[1].lower()
    saved_name = f"{job_id}.{ext}"
    save_path = UPLOAD_FOLDER / saved_name
    file.save(save_path)

    # Get basic metadata
    try:
        metadata = get_audio_metadata(str(save_path))
    except Exception as e:
        logger.warning(f"Could not read metadata: {e}")
        metadata = {}

    logger.info(f"Uploaded: {filename} → job_id={job_id}")
    return jsonify({
        "job_id": job_id,
        "filename": filename,
        "metadata": metadata,
        "message": "File uploaded successfully. Call /api/process to start analysis.",
    })


@app.route("/api/process/<job_id>", methods=["POST"])
def process_audio(job_id: str):
    """
    Full processing pipeline for an uploaded audio file:
    1. Preprocess (noise reduction + normalization)
    2. Transcribe with Whisper
    3. Segment into topics
    4. Enrich each segment (keywords, summary, sentiment)
    """
    # Find uploaded file
    matches = list(UPLOAD_FOLDER.glob(f"{job_id}.*"))
    if not matches:
        return jsonify({"error": "Job not found"}), 404

    input_path = str(matches[0])
    processed_path = str(PROCESSED_FOLDER / f"{job_id}.wav")
    result_path = RESULTS_FOLDER / f"{job_id}.json"

    # Return cached result if already processed
    if result_path.exists():
        with open(result_path) as f:
            data = json.load(f)
        # Backfill topic_name for old cached results
        needs_save = False
        for seg in data.get("segments", []):
            if "topic_name" not in seg:
                kws = [(k["word"], k["score"]) for k in seg.get("keywords", [])]
                seg["topic_name"] = generate_topic_name(kws, seg.get("summary", ""))
                needs_save = True
        if needs_save:
            with open(result_path, "w") as f:
                json.dump(data, f, indent=2)
        return jsonify(data)

    try:
        # Step 1: Preprocess audio
        logger.info(f"[{job_id}] Preprocessing audio...")
        audio_meta = preprocess_audio(input_path, processed_path)

        # Step 2: Transcribe
        logger.info(f"[{job_id}] Transcribing with Whisper...")
        model = get_whisper_model()
        transcript = transcribe(processed_path, model=model)

        # Step 3: Segment
        logger.info(f"[{job_id}] Segmenting topics...")
        raw_segments = transcript["segments"]
        topic_segments = segment_transcript(raw_segments)

        # Step 4: Enrich segments
        logger.info(f"[{job_id}] Enriching segments...")
        enriched = []
        for seg in topic_segments:
            enrichment = enrich_segment(seg.text, seg.segment_id)
            enriched.append({
                "segment_id": seg.segment_id,
                "topic_name": enrichment["topic_name"],
                "start_time": seg.start_time,
                "end_time": seg.end_time,
                "duration": round(seg.end_time - seg.start_time, 2),
                "text": seg.text,
                "summary": enrichment["summary"],
                "keywords": enrichment["keywords"],
                "sentiment": enrichment["sentiment"],
                "word_count": enrichment["word_count"],
            })

        result = {
            "job_id": job_id,
            "audio_metadata": audio_meta,
            "transcript": {
                "full_text": transcript["full_text"],
                "language": transcript["language"],
                "duration": transcript["duration"],
            },
            "segments": enriched,
            "segment_count": len(enriched),
        }

        # Cache result
        with open(result_path, "w") as f:
            json.dump(result, f, indent=2)

        logger.info(f"[{job_id}] Done. {len(enriched)} segments found.")
        return jsonify(result)

    except Exception as e:
        logger.error(f"[{job_id}] Processing failed: {e}", exc_info=True)
        return jsonify({"error": str(e)}), 500


@app.route("/api/results/<job_id>", methods=["GET"])
def get_results(job_id: str):
    """Retrieve cached results for a processed job."""
    result_path = RESULTS_FOLDER / f"{job_id}.json"
    if not result_path.exists():
        return jsonify({"error": "Results not found. Run /api/process first."}), 404
    with open(result_path) as f:
        data = json.load(f)
    # Backfill topic_name for old cached results that lack it
    needs_save = False
    for seg in data.get("segments", []):
        if "topic_name" not in seg:
            kws = [(k["word"], k["score"]) for k in seg.get("keywords", [])]
            seg["topic_name"] = generate_topic_name(kws, seg.get("summary", ""))
            needs_save = True
    if needs_save:
        with open(result_path, "w") as f:
            json.dump(data, f, indent=2)
    return jsonify(data)


@app.route("/api/search/<job_id>", methods=["GET"])
def search_transcript(job_id: str):
    """
    Search within a processed transcript.
    Query param: ?q=keyword
    """
    query = request.args.get("q", "").lower().strip()
    if not query:
        return jsonify({"error": "Provide ?q=search_term"}), 400

    result_path = RESULTS_FOLDER / f"{job_id}.json"
    if not result_path.exists():
        return jsonify({"error": "Results not found"}), 404

    with open(result_path) as f:
        data = json.load(f)

    matches = []
    for seg in data.get("segments", []):
        if query in seg["text"].lower():
            # Find sentence-level matches
            sentences = seg["text"].split(". ")
            matching_sentences = [s for s in sentences if query in s.lower()]
            matches.append({
                "segment_id": seg["segment_id"],
                "start_time": seg["start_time"],
                "end_time": seg["end_time"],
                "matching_sentences": matching_sentences[:3],
                "keywords": seg["keywords"],
            })

    return jsonify({"query": query, "matches": matches, "total": len(matches)})


@app.route("/api/audio/<job_id>", methods=["GET"])
def stream_audio(job_id: str):
    """Stream the original uploaded audio file for the podcast player."""
    matches = list(UPLOAD_FOLDER.glob(f"{job_id}.*"))
    if not matches:
        return jsonify({"error": "Audio not found"}), 404
    file_path = matches[0]
    ext = file_path.suffix.lower().lstrip(".")
    mime_map = {"mp3": "audio/mpeg", "wav": "audio/wav", "m4a": "audio/mp4",
                "ogg": "audio/ogg", "flac": "audio/flac", "mp4": "audio/mp4"}
    mime = mime_map.get(ext, "audio/mpeg")
    return send_from_directory(str(UPLOAD_FOLDER.resolve()), file_path.name,
                               mimetype=mime, conditional=True)


@app.route("/api/jobs", methods=["GET"])
def list_jobs():
    """List all processed jobs."""
    jobs = []
    for result_file in RESULTS_FOLDER.glob("*.json"):
        job_id = result_file.stem
        with open(result_file) as f:
            data = json.load(f)
        jobs.append({
            "job_id": job_id,
            "duration": data.get("transcript", {}).get("duration"),
            "segment_count": data.get("segment_count"),
            "language": data.get("transcript", {}).get("language"),
        })
    return jsonify({"jobs": jobs})


@app.route("/api/test/health", methods=["GET"])
def test_health():
    """Detailed system health check for the Testing page."""
    import sys
    checks = {}

    # Python version
    checks["python"] = {"status": "ok", "value": sys.version.split()[0]}

    # Whisper model
    try:
        m = get_whisper_model()
        checks["whisper"] = {"status": "ok", "value": f"model loaded ({os.getenv('WHISPER_MODEL','base')})"}
    except Exception as e:
        checks["whisper"] = {"status": "error", "value": str(e)}

    # KeyBERT
    try:
        from keybert import KeyBERT
        KeyBERT(model="all-MiniLM-L6-v2")
        checks["keybert"] = {"status": "ok", "value": "KeyBERT ready"}
    except Exception as e:
        checks["keybert"] = {"status": "error", "value": str(e)}

    # NLTK
    try:
        import nltk
        nltk.data.find("tokenizers/punkt")
        checks["nltk"] = {"status": "ok", "value": "punkt tokenizer available"}
    except Exception as e:
        checks["nltk"] = {"status": "warn", "value": "punkt not found, will auto-download"}

    # FFmpeg
    import subprocess
    try:
        r = subprocess.run(["ffmpeg", "-version"], capture_output=True, timeout=5)
        ver = r.stdout.decode().split("\n")[0] if r.returncode == 0 else "not found"
        checks["ffmpeg"] = {"status": "ok" if r.returncode == 0 else "error", "value": ver}
    except Exception as e:
        checks["ffmpeg"] = {"status": "error", "value": str(e)}

    # Jobs on disk
    job_count = len(list(RESULTS_FOLDER.glob("*.json")))
    checks["storage"] = {"status": "ok", "value": f"{job_count} processed jobs on disk"}

    overall = "ok" if all(v["status"] != "error" for v in checks.values()) else "degraded"
    return jsonify({"status": overall, "checks": checks})


@app.route("/api/test/segment", methods=["POST"])
def test_segment():
    """
    Re-run enrichment (keywords, summary, sentiment) on a given text snippet.
    Body: { "text": "...", "segment_id": 0 }
    """
    body = request.get_json(force=True)
    text = (body.get("text") or "").strip()
    segment_id = body.get("segment_id", 0)
    if not text:
        return jsonify({"error": "No text provided"}), 400
    try:
        result = enrich_segment(text, segment_id)
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    port = int(os.getenv("PORT", 5000))
    debug = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)
