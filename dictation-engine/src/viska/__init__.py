__version__ = "0.9.0"

# Set before importing NumPy and CTranslate2. Small mel transforms do not
# need another thread pool, and idle OpenMP workers should yield the CPU.
import os

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")
