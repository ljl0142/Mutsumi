import sys


def die(message):
    sys.stderr.write(message)
    sys.exit(1)


def main():
    if len(sys.argv) < 2:
        die("mode is required: text, render, or select")

    mode = sys.argv[1].strip().lower()
    if mode == "text":
        from pdfium_text import main as run
    elif mode == "render":
        from pdfium_render import main as run
    elif mode == "select":
        from pdfium_select import main as run
    else:
        die(f"unsupported mode: {mode}")

    run()


if __name__ == "__main__":
    main()
