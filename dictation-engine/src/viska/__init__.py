import os

__version__ = "0.10.0"

# Configure before importing NumPy or CTranslate2. Mel transforms are small,
# and sleeping between every decoder operation was costly on Windows. Let
# Intel OpenMP spin for 1 ms, then yield. Respect explicit operator settings.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
if "OMP_WAIT_POLICY" not in os.environ:
    os.environ.setdefault("KMP_BLOCKTIME", "1")
