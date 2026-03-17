"""
Speech-to-Text Module
Uses OpenAI Whisper for automatic speech recognition with word-level timestamps.
"""

import whisper
import torch
import numpy as np
from dataclasses import dataclass


@dataclass
class TranscriptSegment:
    start: float
    end: float
    text: str


def get_device() -> str:
    """Select best available device."""
    return "cuda" if torch.cuda.is_available() else "cpu"


def load_model(model_size: str = "base"):
    """
    Load Whisper model.
    Sizes: tiny, base, small, medium, large
    'base' is a good balance of speed and accuracy.
    """
    device = get_device()
    model = whisper.load_model(model_size, device=device)
    return model


def transcribe(audio_path: str, model=None, model_size: str = "base") -> dict:
    """
    Transcribe audio file using Whisper.

    Returns:
        {
            "full_text": str,
            "segments": [{"start": float, "end": float, "text": str}],
            "language": str,
            "duration": float
        }
    """
    if model is None:
        model = load_model(model_size)

    result = model.transcribe(
        audio_path,
        verbose=False,
        word_timestamps=False,
        condition_on_previous_text=False,
    )

    segments = [
        TranscriptSegment(
            start=round(seg["start"], 2),
            end=round(seg["end"], 2),
            text=seg["text"].strip(),
        )
        for seg in result["segments"]
    ]

    full_text = " ".join(seg.text for seg in segments)

    return {
        "full_text": full_text,
        "segments": [{"start": s.start, "end": s.end, "text": s.text} for s in segments],
        "language": result.get("language", "en"),
        "duration": segments[-1].end if segments else 0,
    }


def compute_wer(reference: str, hypothesis: str) -> float:
    """
    Compute Word Error Rate (WER) between reference and hypothesis transcripts.
    WER = (S + D + I) / N  where S=substitutions, D=deletions, I=insertions, N=reference words
    """
    ref_words = reference.lower().split()
    hyp_words = hypothesis.lower().split()

    # Dynamic programming for edit distance
    d = np.zeros((len(ref_words) + 1, len(hyp_words) + 1), dtype=int)
    for i in range(len(ref_words) + 1):
        d[i][0] = i
    for j in range(len(hyp_words) + 1):
        d[0][j] = j

    for i in range(1, len(ref_words) + 1):
        for j in range(1, len(hyp_words) + 1):
            if ref_words[i - 1] == hyp_words[j - 1]:
                d[i][j] = d[i - 1][j - 1]
            else:
                d[i][j] = 1 + min(d[i - 1][j], d[i][j - 1], d[i - 1][j - 1])

    wer = d[len(ref_words)][len(hyp_words)] / max(len(ref_words), 1)
    return round(wer, 4)
