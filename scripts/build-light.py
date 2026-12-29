"""Build on the target OS/architecture after npm ci + npm run build."""
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def build():
    if not (ROOT / "apps/frontend/dist/index.html").is_file():
        raise SystemExit("Primero ejecutá npm ci y npm run build en apps/frontend.")
    node = shutil.which("node")
    if not node:
        raise SystemExit("Node no está instalado.")
    args = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--onedir", "--windowed",
            "--name", "SingUp-Light", "--paths", str(ROOT / "apps/backend"),
            "--hidden-import", "app.main", "--collect-all", "uvicorn", "--collect-all", "yt_dlp",
            "--collect-all", "imageio_ffmpeg", "--collect-all", "certifi",
            "--hidden-import", "sqlalchemy.sql.default_comparator"]
    if sys.platform == "darwin":
        args += ["--osx-bundle-identifier", "ar.singup.light"]
    resources = [
        (ROOT / "apps/frontend/dist", "apps/frontend/dist"),
        (ROOT / "apps/frontend/src", "apps/frontend/src"),
        (ROOT / "apps/frontend/shared", "apps/frontend/shared"),
        (ROOT / "apps/frontend/public/native-stage.mjs", "apps/frontend/public"),
        (ROOT / "apps/frontend/node_modules/playwright-core", "apps/frontend/node_modules/playwright-core"),
        (ROOT / "scripts", "scripts"),
        (Path(node), "runtime"),
    ]
    if sys.platform == "darwin":
        resources.append((ROOT / "waiting-music", "waiting-music"))
    for source, destination in resources:
        args += ["--add-data", f"{source}{os.pathsep}{destination}"]
    args.append(str(ROOT / "desktop.py"))
    subprocess.run(args, cwd=ROOT, check=True)
    output = ROOT / "dist"
    if sys.platform == "darwin":
        for bundled_node in (output / "SingUp-Light.app").rglob("runtime/node"):
            bundled_node.chmod(0o755)
        artifact = f"SingUp-Light-macOS-{platform.machine()}.zip"
        subprocess.run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent",
                        str(output / "SingUp-Light.app"), str(output / artifact)], check=True)
    else:
        folder = output / "SingUp-Light"
        (folder / "portable.txt").write_text("Guardar los datos junto al ejecutable.\n", encoding="utf-8")
        shutil.copy2(ROOT / "README.md", folder / "LEEME.md")
        shutil.copytree(ROOT / "waiting-music", folder / "waiting-music", dirs_exist_ok=True)
        artifact = f"SingUp-Light-Windows-{platform.machine()}"
        shutil.make_archive(str(output / artifact), "zip", output, "SingUp-Light")
        artifact += ".zip"
    print(output / artifact)


if __name__ == "__main__":
    build()
