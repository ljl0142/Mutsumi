from argostranslate import package


def main():
    required = {("en", "zh"), ("zh", "en")}
    installed = {(model.from_code, model.to_code) for model in package.get_installed_packages()}
    missing = required - installed
    if not missing:
        return

    package.update_package_index()
    available = {
        (model.from_code, model.to_code): model
        for model in package.get_available_packages()
        if model.package_version == "1.9"
    }
    for pair in sorted(missing):
        model = available.get(pair)
        if model is None:
            raise RuntimeError(f"Argos model 1.9 is unavailable for {pair[0]} -> {pair[1]}.")
        print(f"Installing Argos model for {pair[0]} -> {pair[1]}.", flush=True)
        package.install_from_path(model.download())


if __name__ == "__main__":
    main()
