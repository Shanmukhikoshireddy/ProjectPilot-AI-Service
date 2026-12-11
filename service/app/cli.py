import argparse
from .config import MODE
from .store import seed, reset
from .search import build
from .embedding import model_directory
from .providers import sprints, items


def main():
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["download", "seed", "reset-demo", "azure-smoke"])
    action = p.parse_args().command
    if action == "download":
        model_directory(True)
    if action == "seed":
        seed()
        build()
    if action == "reset-demo":
        reset()
    if action == "azure-smoke":
        if MODE != "azure":
            raise SystemExit("Enable azure mode first")
        rows = sprints()
        print(len(rows), "iterations")
        if rows:
            print(len(items(rows[0])), "items in first iteration")


if __name__ == "__main__":
    main()
