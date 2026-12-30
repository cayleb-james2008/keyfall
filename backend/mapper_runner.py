"""Subprocess shim for Mapperatorinator inference on Python 3.14 + Hydra 1.3.2."""

from __future__ import annotations

import argparse
import runpy
import sys
from pathlib import Path


def _patch_argparse_py314() -> None:
    """Hydra 1.3.2 passes a non-string LazyCompletionHelp to argparse.add_argument.

    Python 3.14's argparse._check_help checks `'%' not in help_string` eagerly,
    which raises TypeError on non-string help objects.
    """
    orig_check = getattr(argparse.ArgumentParser, "_check_help", None)
    if orig_check is None:
        return

    def safe_check_help(self, action):  # type: ignore[no-untyped-def]
        if action.help is not None and not isinstance(action.help, str):
            return None
        return orig_check(self, action)

    argparse.ArgumentParser._check_help = safe_check_help  # type: ignore[method-assign]


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: mapper_runner.py <mapperatorinator_dir> [hydra args...]")
    mapper_dir = Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(mapper_dir))
    sys.argv = [str(mapper_dir / "inference.py"), *sys.argv[2:]]
    _patch_argparse_py314()
    runpy.run_path(str(mapper_dir / "inference.py"), run_name="__main__")


if __name__ == "__main__":
    main()
