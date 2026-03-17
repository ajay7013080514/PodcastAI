"""
Topic Segmentation Module
Implements TextTiling and transformer-based (sentence embeddings) segmentation
to detect natural topic boundaries in transcripts.
"""

import re
import numpy as np
from typing import List
from dataclasses import dataclass, field

import nltk
from nltk.tokenize import sent_tokenize
from sklearn.metrics.pairwise import cosine_similarity

# Download required NLTK data
nltk.download("punkt", quiet=True)
nltk.download("punkt_tab", quiet=True)
nltk.download("stopwords", quiet=True)


@dataclass
class TopicSegment:
    segment_id: int
    start_time: float
    end_time: float
    text: str
    sentences: List[str] = field(default_factory=list)


def _split_into_sentences(text: str) -> List[str]:
    """Split text into sentences using NLTK."""
    return [s.strip() for s in sent_tokenize(text) if s.strip()]


def _get_sentence_embeddings(sentences: List[str]) -> np.ndarray:
    """
    Generate sentence embeddings using a lightweight TF-IDF approach
    (falls back gracefully if transformers are unavailable).
    """
    try:
        from sentence_transformers import SentenceTransformer
        model = SentenceTransformer("all-MiniLM-L6-v2")
        return model.encode(sentences, show_progress_bar=False)
    except ImportError:
        # Fallback: TF-IDF vectors
        from sklearn.feature_extraction.text import TfidfVectorizer
        vectorizer = TfidfVectorizer(stop_words="english", max_features=500)
        try:
            return vectorizer.fit_transform(sentences).toarray()
        except ValueError:
            return np.eye(len(sentences))


def _compute_similarity_scores(embeddings: np.ndarray, window: int = 3) -> np.ndarray:
    """
    Compute cosine similarity between adjacent sentence windows.
    Lower similarity = potential topic boundary.
    """
    n = len(embeddings)
    scores = np.ones(n)

    for i in range(window, n - window):
        left = embeddings[max(0, i - window):i]
        right = embeddings[i:min(n, i + window)]
        left_mean = np.mean(left, axis=0, keepdims=True)
        right_mean = np.mean(right, axis=0, keepdims=True)
        sim = cosine_similarity(left_mean, right_mean)[0][0]
        scores[i] = sim

    return scores


def _find_boundaries(scores: np.ndarray, threshold_factor: float = 0.85) -> List[int]:
    """
    Identify topic boundary indices where similarity drops below threshold.
    Uses a dynamic threshold based on mean and std of scores.
    """
    mean_score = np.mean(scores)
    std_score = np.std(scores)
    threshold = mean_score - threshold_factor * std_score

    boundaries = []
    for i in range(1, len(scores) - 1):
        if scores[i] < threshold and scores[i] < scores[i - 1] and scores[i] < scores[i + 1]:
            boundaries.append(i)

    return boundaries


def segment_transcript(
    transcript_segments: List[dict],
    min_segment_sentences: int = 3,
    window_size: int = 3,
) -> List[TopicSegment]:
    """
    Main segmentation pipeline.

    Args:
        transcript_segments: List of {"start", "end", "text"} dicts from Whisper
        min_segment_sentences: Minimum sentences per topic segment
        window_size: Window for similarity computation

    Returns:
        List of TopicSegment objects
    """
    if not transcript_segments:
        return []

    # Flatten all whisper segments into sentences with time mapping
    all_sentences = []
    sentence_times = []  # (start, end) for each sentence

    for seg in transcript_segments:
        sents = _split_into_sentences(seg["text"])
        if not sents:
            continue
        # Distribute time evenly across sentences in this whisper segment
        seg_duration = seg["end"] - seg["start"]
        time_per_sent = seg_duration / len(sents)
        for i, sent in enumerate(sents):
            all_sentences.append(sent)
            s_start = seg["start"] + i * time_per_sent
            s_end = s_start + time_per_sent
            sentence_times.append((round(s_start, 2), round(s_end, 2)))

    if len(all_sentences) < 2:
        # Not enough content to segment
        return [
            TopicSegment(
                segment_id=0,
                start_time=transcript_segments[0]["start"],
                end_time=transcript_segments[-1]["end"],
                text=" ".join(s["text"] for s in transcript_segments),
                sentences=all_sentences,
            )
        ]

    # Compute embeddings and similarity
    embeddings = _get_sentence_embeddings(all_sentences)
    scores = _compute_similarity_scores(embeddings, window=window_size)
    boundaries = _find_boundaries(scores)

    # Build topic segments from boundaries
    split_points = [0] + boundaries + [len(all_sentences)]
    topic_segments = []

    for idx in range(len(split_points) - 1):
        start_idx = split_points[idx]
        end_idx = split_points[idx + 1]

        # Merge tiny segments with previous
        if end_idx - start_idx < min_segment_sentences and topic_segments:
            prev = topic_segments[-1]
            prev.sentences.extend(all_sentences[start_idx:end_idx])
            prev.text = " ".join(prev.sentences)
            prev.end_time = sentence_times[end_idx - 1][1]
            continue

        seg_sentences = all_sentences[start_idx:end_idx]
        seg_text = " ".join(seg_sentences)
        seg_start = sentence_times[start_idx][0]
        seg_end = sentence_times[end_idx - 1][1]

        topic_segments.append(
            TopicSegment(
                segment_id=len(topic_segments),
                start_time=seg_start,
                end_time=seg_end,
                text=seg_text,
                sentences=seg_sentences,
            )
        )

    return topic_segments
