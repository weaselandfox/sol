# Sol, the Weasel & Fox version

> [!IMPORTANT]
> **Looking for Sol? You probably want [the original](https://github.com/ospfranco/sol)** by Oscar
> Franco: stable releases, automatic updates and a community. Install it with
> `brew install --cask sol`.
>
> This version has no releases or downloads: you [build it yourself](#install).
> `brew install --cask sol` does **not** install it.

Sol is an open source launcher for macOS: it finds and opens apps, bookmarks, quick links and
settings, runs your scripts, calculates, converts units and time zones, translates and finds emoji.

This version began as a fork of the original. It is developed on its own and by now differs a lot:

- **Fewer features:** no window management, calendar or clipboard manager, among
  [others](docs/fork/specs/06-lean.md).
- **Private:** no updater and no crash reporting. Sol itself only goes online to translate; web
  searches and links open in your browser.
- **Careful with your data:** it keeps your edits by hand, never replaces settings it can't read without
  a copy, and asks before it deletes a quick link or empties the Trash.
- **Faster and more precise:** a search that learns what you use, a calculator that reads both `1.234,5`
  and `1,234.5`, and less work each time Sol opens.
- **Tested:** automatic tests drive the real app.

[`FORK.md`](FORK.md) says more.

## Install

You need a Mac with Apple silicon, macOS 26 or later, [Homebrew](https://brew.sh), Xcode 26 or later, and an
Apple account added in Xcode to sign the app.

1. **Get a certificate to sign with.** In Xcode: Settings → Accounts → your account → **Manage
   Certificates** → **+** → **Apple Development**. A free Apple account will do.

2. **Remove the original, if you installed it with Homebrew.** Otherwise Homebrew still manages
   `Sol.app` and can overwrite this version. Your settings stay.

   ```sh
   brew uninstall --cask sol
   ```

3. **Get the code, build and install.**

   ```sh
   git clone https://github.com/weaselandfox/sol.git
   cd sol
   ./scripts/install-local.sh
   ```

   This builds the app, moves any existing `/Applications/Sol.app` to the Trash, and installs and
   opens the new one. macOS then asks for Accessibility and other permissions, also if you had
   already given them to the original.

This version has the same app name, bundle ID and settings folder (`~/.config/sol/`) as the original.
Your settings carry over, but you can't use the two side by side.

### Update

In the `sol` folder:

```sh
git pull --rebase --autostash
./scripts/install-local.sh
```

### Go back to the original

Quit Sol, move `/Applications/Sol.app` to the Trash, then:

```sh
brew install --cask sol
```

## Problems and changes

Please don't report problems with this version to the original project. A
[pull request](https://github.com/weaselandfox/sol/pulls) here is welcome.

- [`CLAUDE.md`](CLAUDE.md): building, running and testing, and the rules for changes.
- [`docs/fork/analysis.md`](docs/fork/analysis.md): the architecture.
- [`docs/fork/testing.md`](docs/fork/testing.md): the tests.

## Credits and license

Sol was made by [Oscar Franco](https://github.com/ospfranco) and its
[contributors](https://github.com/ospfranco/sol/graphs/contributors). This version is kept by
[Weasel & Fox](https://github.com/weaselandfox) and isn't affiliated with the original project.

[MIT License](LICENSE), like the original.
