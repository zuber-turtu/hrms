import os
import uuid
from typing import Optional, Tuple
from .base import BaseStorageProvider


class LocalStorageProvider(BaseStorageProvider):
    """
    Local filesystem storage provider:
    - Public assets (avatars, icons) are saved to static/uploads/avatars/
    - Confidential documents (KYC, contracts, etc.) are isolated in storage/private_documents/
      and are NEVER accessible through public static mounts.
    """

    def __init__(
        self,
        base_upload_dir: str = "static/uploads",
        private_upload_dir: str = "storage/private_documents",
    ):
        self.base_upload_dir = os.path.abspath(base_upload_dir)
        self.private_upload_dir = os.path.abspath(private_upload_dir)
        os.makedirs(self.base_upload_dir, exist_ok=True)
        os.makedirs(self.private_upload_dir, exist_ok=True)

    PRIVATE_FOLDERS = frozenset({"documents", "private", "kyc", "letter_templates"})
    PUBLIC_FOLDERS = frozenset({"avatars", "branding", "company", "logos", "icons", "misc"})
    ALLOWED_PUBLIC_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".gif", ".webp", ".ico", ".bmp"})

    def upload_file(
        self,
        file_bytes: bytes,
        filename: str,
        content_type: str = "image/jpeg",
        folder: Optional[str] = "avatars",
    ) -> Tuple[str, Optional[str]]:
        safe_name = os.path.basename(str(filename or "").replace("\\", "/"))
        ext = os.path.splitext(safe_name)[1].lower()
        if not ext:
            ext = ".jpg" if "jpeg" in (content_type or "").lower() else ".png"

        raw_folder = (folder or "avatars").strip().lower()
        if ".." in raw_folder or "/" in raw_folder or "\\" in raw_folder:
            raise ValueError(f"Invalid storage folder: {folder!r}")

        is_private = raw_folder in self.PRIVATE_FOLDERS
        unique_filename = f"{uuid.uuid4().hex[:12]}{ext}"

        if is_private:
            target_dir = self.private_upload_dir
            os.makedirs(target_dir, exist_ok=True)
            file_path = os.path.join(target_dir, unique_filename)
            if not self._is_safe_path(file_path):
                raise ValueError("Resolved upload path is outside allowed storage directories.")
            relative_url = f"private://documents/{unique_filename}"
        else:
            if raw_folder not in self.PUBLIC_FOLDERS:
                raise ValueError(f"Disallowed public storage folder: {folder!r}")
            if ext not in self.ALLOWED_PUBLIC_EXTENSIONS:
                raise ValueError(
                    f"File extension '{ext}' is not allowed in public folder '{raw_folder}'."
                )
            target_dir = os.path.join(self.base_upload_dir, raw_folder)
            os.makedirs(target_dir, exist_ok=True)
            file_path = os.path.join(target_dir, unique_filename)
            if not self._is_safe_path(file_path):
                raise ValueError("Resolved upload path is outside allowed storage directories.")
            relative_url = f"/static/uploads/{raw_folder}/{unique_filename}"

        with open(file_path, "wb") as f:
            f.write(file_bytes)

        return relative_url, unique_filename

    def _is_safe_path(self, file_path: str) -> bool:
        """Defense-in-depth against directory traversal and sibling-prefix bypasses."""
        resolved = os.path.normcase(os.path.realpath(file_path))
        base_dir = os.path.normcase(os.path.realpath(self.base_upload_dir))
        private_dir = os.path.normcase(os.path.realpath(self.private_upload_dir))
        try:
            if os.path.commonpath([resolved, base_dir]) == base_dir:
                return True
        except ValueError:
            pass
        try:
            if os.path.commonpath([resolved, private_dir]) == private_dir:
                return True
        except ValueError:
            pass
        return False

    def _resolve_local_path(self, file_identifier: str) -> Optional[str]:
        if not file_identifier:
            return None

        file_identifier_clean = str(file_identifier).strip()
        if "\x00" in file_identifier_clean:
            return None
        norm_id = file_identifier_clean.replace("\\", "/")

        # Reject explicit parent-directory traversal segments up front
        raw_parts = [p for p in norm_id.split("/") if p]
        if ".." in raw_parts:
            return None

        # Case 1: Private scheme
        if norm_id.startswith("private://documents/"):
            base_name = os.path.basename(norm_id.replace("private://documents/", "", 1))
            file_path = os.path.join(self.private_upload_dir, base_name)
        elif norm_id.startswith("private://"):
            base_name = os.path.basename(norm_id.replace("private://", "", 1))
            file_path = os.path.join(self.private_upload_dir, base_name)
        # Case 2: Legacy or static URL path
        elif norm_id.startswith("/static/uploads/documents/"):
            base_name = os.path.basename(norm_id.replace("/static/uploads/documents/", "", 1))
            # First check private storage, fallback to static if not yet moved
            file_path = os.path.join(self.private_upload_dir, base_name)
            if not os.path.exists(file_path):
                file_path = os.path.join(self.base_upload_dir, "documents", base_name)
        elif norm_id.startswith("/static/uploads/letter_templates/"):
            base_name = os.path.basename(norm_id.replace("/static/uploads/letter_templates/", "", 1))
            file_path = os.path.join(self.private_upload_dir, base_name)
            if not os.path.exists(file_path):
                file_path = os.path.join(self.base_upload_dir, "letter_templates", base_name)
        elif norm_id.startswith("/static/uploads/"):
            clean_rel = norm_id.replace("/static/uploads/", "", 1).lstrip("/")
            file_path = os.path.join(self.base_upload_dir, clean_rel)
        elif norm_id.startswith("storage/private_documents/"):
            base_name = os.path.basename(norm_id.replace("storage/private_documents/", "", 1))
            file_path = os.path.join(self.private_upload_dir, base_name)
        elif "/" in norm_id:
            base_name = os.path.basename(norm_id)
            file_path = os.path.join(self.private_upload_dir, base_name)
            if not os.path.exists(file_path):
                file_path = os.path.join(self.base_upload_dir, norm_id.lstrip("/"))
        else:
            base_name = os.path.basename(norm_id)
            file_path = os.path.join(self.private_upload_dir, base_name)
            if not os.path.exists(file_path):
                file_path = os.path.join(self.base_upload_dir, "documents", base_name)
            if not os.path.exists(file_path):
                file_path = os.path.join(self.base_upload_dir, "avatars", base_name)

        if not self._is_safe_path(file_path):
            return None
        return file_path

    def file_exists(self, file_identifier: str) -> bool:
        if not file_identifier:
            return False
        file_path = self._resolve_local_path(file_identifier)
        return bool(file_path and os.path.exists(file_path) and os.path.isfile(file_path))

    def delete_file(self, file_identifier: str) -> bool:
        if not file_identifier:
            return False
        file_path = self._resolve_local_path(file_identifier)
        if file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
                return True
            except Exception:
                return False
        return False

    def get_file_bytes(self, file_identifier: str) -> Optional[bytes]:
        if not file_identifier:
            return None
        file_path = self._resolve_local_path(file_identifier)
        if file_path and os.path.exists(file_path) and os.path.isfile(file_path):
            try:
                with open(file_path, "rb") as f:
                    return f.read()
            except Exception:
                return None
        return None
