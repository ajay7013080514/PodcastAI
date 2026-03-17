"""
Audio Preprocessing Module
Handles noise reduction, normalization, and audio chunking using LibROSA and PyDub.
"""

import os
import numpy as np
import librosa
import soundfile as sf
from pydub import AudioSegment
from pydub.effects import normalize


def load_audio(file_path: str, target_sr: int = 16000):
    """Load audio file and resample to target sample rate."""
    audio, sr = librosa.load(file_path, sr=target_sr, mono=True)
    return audio, sr


def reduce_noise(audio: np.ndarray, sr: int) -> np.ndarray:
    """
    Simple noise reduction using spectral gating.
    Estimates noise from the first 0.5s and subtracts it.
    """
    # Estimate noise profile from first 500ms
    noise_sample = audio[:int(sr * 0.5)]
    noise_stft = np.abs(librosa.stft(noise_sample))
    noise_profile = np.mean(noise_stft, axis=1, keepdims=True)

    # Apply spectral subtraction
    audio_stft = librosa.stft(audio)
    audio_mag = np.abs(audio_stft)
    audio_phase = np.angle(audio_stft)

    # Subtract noise profile with flooring at 0
    cleaned_mag = np.maximum(audio_mag - noise_profile * 1.5, 0)
    cleaned_stft = cleaned_mag * np.exp(1j * audio_phase)
    cleaned_audio = librosa.istft(cleaned_stft)

    return cleaned_audio


def normalize_audio(audio: np.ndarray) -> np.ndarray:
    """Normalize audio to [-1, 1] range."""
    max_val = np.max(np.abs(audio))
    if max_val > 0:
        return audio / max_val
    return audio


def preprocess_audio(input_path: str, output_path: str, target_sr: int = 16000) -> dict:
    """
    Full preprocessing pipeline:
    1. Load audio
    2. Noise reduction
    3. Normalization
    4. Save cleaned audio

    Returns metadata about the processed audio.
    """
    # Load
    audio, sr = load_audio(input_path, target_sr)
    duration = librosa.get_duration(y=audio, sr=sr)

    # Process
    audio = reduce_noise(audio, sr)
    audio = normalize_audio(audio)

    # Save processed audio
    sf.write(output_path, audio, sr)

    return {
        "duration_seconds": round(duration, 2),
        "sample_rate": sr,
        "output_path": output_path,
        "channels": 1,
    }


def get_audio_metadata(file_path: str) -> dict:
    """Extract basic metadata from an audio file."""
    audio, sr = librosa.load(file_path, sr=None, mono=False)
    duration = librosa.get_duration(y=audio, sr=sr)

    # Handle mono vs stereo
    channels = 1 if audio.ndim == 1 else audio.shape[0]

    return {
        "duration_seconds": round(duration, 2),
        "sample_rate": sr,
        "channels": channels,
        "file_size_mb": round(os.path.getsize(file_path) / (1024 * 1024), 2),
    }
