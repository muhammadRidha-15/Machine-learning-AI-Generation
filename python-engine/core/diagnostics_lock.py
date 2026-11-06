"""OS locks compatible with the Rust diagnostics writer's lock protocol."""

import os
import time
from pathlib import Path


class DiagnosticLock:
    """Hold an exclusive advisory lock until closed; lock files are never removed."""

    def __init__(self, path: Path, *, create: bool = True, timeout: float = 0.05):
        flags = os.O_RDWR | (os.O_CREAT if create else 0)
        self._fd = os.open(path, flags, 0o600)
        self._overlapped = None
        try:
            deadline = time.monotonic() + timeout
            while not self._try_lock():
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("diagnostic lock timeout")
                time.sleep(min(0.005, remaining))
        except BaseException:
            os.close(self._fd)
            self._fd = None
            raise

    def _try_lock(self) -> bool:
        if os.name == "nt":
            return self._try_lock_windows()
        import fcntl
        try:
            fcntl.flock(self._fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except BlockingIOError:
            return False

    def _try_lock_windows(self) -> bool:
        import ctypes
        import msvcrt
        from ctypes import wintypes

        class Overlapped(ctypes.Structure):
            _fields_ = [("Internal", ctypes.c_size_t), ("InternalHigh", ctypes.c_size_t),
                        ("Offset", wintypes.DWORD), ("OffsetHigh", wintypes.DWORD),
                        ("hEvent", wintypes.HANDLE)]

        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        lock = kernel.LockFileEx
        lock.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD,
                         wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(Overlapped)]
        lock.restype = wintypes.BOOL
        overlapped = Overlapped()
        if lock(msvcrt.get_osfhandle(self._fd), 3, 0, 0xFFFFFFFF, 0xFFFFFFFF, ctypes.byref(overlapped)):
            self._overlapped = overlapped
            return True
        error = ctypes.get_last_error()
        if error == 33:  # ERROR_LOCK_VIOLATION
            return False
        raise ctypes.WinError(error)

    def close(self) -> None:
        if self._fd is not None:
            # Closing the descriptor releases both flock and LockFileEx locks.
            os.close(self._fd)
            self._fd = None

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()
