# Podcast Analyzer – Automated Transcription & Topic Segmentation

An AI-powered system that transcribes podcast audio and segments it into distinct topical sections with keyword extraction, summarization, and sentiment analysis.

## Architecture

```
Audio Upload → Audio Preprocessing → Whisper STT → Topic Segmentation → Enrichment (Keywords + Summary + Sentiment) → REST API → React UI
```

## Project Structure

```
podcast-analyzer/
├── backend/
│   ├── app.py              # Flask REST API
│   ├── audio_processor.py  # LibROSA/PyDub noise reduction & normalization
│   ├── transcriber.py      # OpenAI Whisper speech-to-text + WER metric
│   ├── segmenter.py        # Sentence-embedding topic segmentation
│   ├── summarizer.py       # KeyBERT keywords + extractive summarization + sentiment
│   └── requirements.txt
├── frontend/
│   ├── index.html          # Single-page app entry
│   ├── app.js              # React UI (upload, segments, transcript, visualizations, search)
│   └── styles.css
└── .env.example
```

## Setup & Run

### 1. Backend

```bash
cd backend

# Create virtual environment
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Download spaCy model
python -m spacy download en_core_web_sm

# Copy env config
cp ../.env.example .env

# Start API server
python app.py
```

The API runs at `http://localhost:5000`.

### 2. Frontend

Open `frontend/index.html` directly in a browser, or serve it with any static server:

```bash
cd frontend
python -m http.server 8080
# Then open http://localhost:8080
```

> The frontend uses React + Plotly via CDN — no build step required.

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| POST | `/api/upload` | Upload audio file |
| POST | `/api/process/<job_id>` | Run full analysis pipeline |
| GET | `/api/results/<job_id>` | Retrieve cached results |
| GET | `/api/search/<job_id>?q=term` | Search within transcript |
| GET | `/api/jobs` | List all processed jobs |

## Pipeline Modules

### 1. Audio Preprocessing (`audio_processor.py`)
- Loads audio with LibROSA (resampled to 16kHz mono)
- Spectral gating noise reduction
- Peak normalization

### 2. Speech-to-Text (`transcriber.py`)
- OpenAI Whisper with word-level timestamps
- Configurable model size via `WHISPER_MODEL` env var
- WER (Word Error Rate) computation for accuracy evaluation

### 3. Topic Segmentation (`segmenter.py`)
- Sentence-level embedding similarity (sentence-transformers or TF-IDF fallback)
- Sliding window cosine similarity scoring
- Dynamic threshold boundary detection
- Merges undersized segments automatically

### 4. Enrichment (`summarizer.py`)
- KeyBERT keyword extraction with MMR diversity
- Extractive summarization with position-weighted sentence scoring
- Rule-based sentiment analysis per segment

## Technologies

| Layer | Tools |
|-------|-------|
| Audio Processing | LibROSA, PyDub, SoundFile |
| Speech-to-Text | OpenAI Whisper |
| NLP | NLTK, scikit-learn, sentence-transformers, KeyBERT |
| Visualization | Plotly.js |
| Web/UI | React 18, Flask, Flask-CORS |

## Datasets

- [Spotify Podcast Dataset](https://podcastsdataset.byspotify.com/)
- [Podcast Transcripts – Kaggle](https://www.kaggle.com/datasets/thoughtvector/podcastreviews)

## Evaluation Criteria

1. **Transcription accuracy** – WER against ground-truth transcripts
2. **Segmentation precision** – Boundary detection vs. manual annotations
3. **UI usability** – Topic navigation, search, and visualization clarity
