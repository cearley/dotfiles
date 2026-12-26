#!/usr/bin/env sh

# Called by bootstrap, which puts Homebrew's folders on PATH.
set -e

# Exit immediately if brew is already in $PATH
command -v brew >/dev/null 2>&1 && exit

case "$(uname -s)" in
    Darwin)
        echo "Installing Homebrew..."
        /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
        # A failed download runs an empty script, which succeeds, so check for brew itself.
        if ! command -v brew >/dev/null 2>&1; then
            echo "❌ Homebrew was not installed. See https://brew.sh, then try again."
            exit 1
        fi
        # chezmoi manages ~/.zprofile, which puts brew on PATH in new shells.
        echo "Homebrew installed successfully!"
        ;;
    Linux)
        echo "Installing package manager on Linux is not implemented"
        exit 1
        ;;
    *)
        echo "unsupported OS"
        exit 1
        ;;
esac
