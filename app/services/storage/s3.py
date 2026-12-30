import logging
import os
import uuid
from typing import Optional, Tuple
from .base import BaseStorageProvider

logger = logging.getLogger(__name__)


class S3StorageProvider(BaseStorageProvider):
    """
    S3 Storage Provider compatible with AWS S3, Cloudflare R2, MinIO, and DigitalOcean Spaces.
    """

    def __init__(
        self,
        bucket_name: Optional[str] = None,
        access_key: Optional[str] = None,
        secret_key: Optional[str] = None,
        endpoint_url: Optional[str] = None,
        public_url_prefix: Optional[str] = None,
        region_name: Optional[str] = None,
    ):
        self.bucket_name = (bucket_name if bucket_name is not None else os.getenv("S3_BUCKET_NAME", "")).strip()
        self.access_key = (access_key if access_key is not None else os.getenv("S3_ACCESS_KEY_ID", "")).strip()
        self.secret_key = (secret_key if secret_key is not None else os.getenv("S3_SECRET_ACCESS_KEY", "")).strip()

        raw_endpoint = endpoint_url if endpoint_url is not None else os.getenv("S3_ENDPOINT_URL", "")
        self.endpoint_url = raw_endpoint.strip() or None

        self.public_url_prefix = (
            public_url_prefix if public_url_prefix is not None else os.getenv("S3_PUBLIC_URL_PREFIX", "")
        ).strip()

        # Priority: explicit arg -> S3_REGION_NAME -> AWS_REGION -> AWS_DEFAULT_REGION
        raw_region = (
            region_name
            or os.getenv("S3_REGION_NAME")
            or os.getenv("AWS_REGION")
            or os.getenv("AWS_DEFAULT_REGION")
            or ""
        ).strip()

        if raw_region:
            self.region_name: Optional[str] = raw_region
        elif self.endpoint_url:
            # Custom S3-compatible endpoints (e.g. Cloudflare R2) commonly use "auto"
            self.region_name = "auto"
        else:
            self.region_name = None

        self._client = None

    def _detect_aws_region(self) -> Optional[str]:
        """Auto-detects an AWS S3 bucket's region via head_bucket response header."""
        if not self.bucket_name or self.endpoint_url is not None:
            return None

        import boto3
        from botocore.exceptions import ClientError

        try:
            probe_client = boto3.client(
                "s3",
                aws_access_key_id=self.access_key or None,
                aws_secret_access_key=self.secret_key or None,
                region_name="us-east-1",
            )
            res = probe_client.head_bucket(Bucket=self.bucket_name)
            headers = res.get("ResponseMetadata", {}).get("HTTPHeaders", {}) or {}
            detected = (
                res.get("BucketRegion")
                or headers.get("x-amz-bucket-region")
                or headers.get("X-Amz-Bucket-Region")
            )
            return detected.strip() if detected else None
        except ClientError as exc:
            headers = (exc.response or {}).get("ResponseMetadata", {}).get("HTTPHeaders", {}) or {}
            detected = headers.get("x-amz-bucket-region") or headers.get("X-Amz-Bucket-Region")
            return detected.strip() if detected else None
        except Exception as exc:
            logger.warning(f"Could not auto-detect AWS S3 bucket region for '{self.bucket_name}': {exc}")
            return None

    def _resolve_region(self) -> Optional[str]:
        """Resolves the signing region, auto-detecting for AWS S3 if missing or 'auto'."""
        if self.endpoint_url is not None:
            return self.region_name if (self.region_name and self.region_name.lower() != "auto") else None

        if self.region_name and self.region_name.lower() != "auto":
            return self.region_name

        detected = self._detect_aws_region()
        if detected:
            self.region_name = detected
            logger.warning(
                f"Auto-detected AWS S3 region '{detected}' for bucket '{self.bucket_name}'. "
                f"Set S3_REGION_NAME={detected} explicitly in your production environment variables."
            )
            return detected

        logger.warning(
            f"S3_REGION_NAME is not set for AWS bucket '{self.bucket_name}' and auto-detection failed. "
            "Presigned URLs may fail with AuthorizationQueryParametersError if the bucket is not in us-east-1."
        )
        return None

    def _get_client(self):
        if self._client is not None:
            return self._client

        import boto3
        from botocore.config import Config

        resolved_region = self._resolve_region()

        if self.endpoint_url is None:
            client_config = Config(
                signature_version="s3v4",
                s3={"addressing_style": "virtual"},
            )
        else:
            client_config = Config(signature_version="s3v4")

        self._client = boto3.client(
            "s3",
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
            endpoint_url=self.endpoint_url,
            region_name=resolved_region,
            config=client_config,
        )
        logger.info(
            f"S3 client ready: bucket='{self.bucket_name}', "
            f"region='{resolved_region or 'auto/default'}', "
            f"custom_endpoint={'yes' if self.endpoint_url else 'no'}"
        )
        return self._client

    def _extract_key(self, file_identifier: str) -> str:
        """Extracts S3 object key from raw keys, s3:// URIs, or full HTTPS URLs."""
        if not file_identifier:
            return ""
        clean = file_identifier.split("?")[0]
        if clean.startswith("s3://"):
            return clean.replace("s3://", "", 1).lstrip("/")
        if "amazonaws.com/" in clean:
            return clean.split("amazonaws.com/", 1)[1].lstrip("/")
        if self.public_url_prefix and clean.startswith(self.public_url_prefix):
            return clean[len(self.public_url_prefix):].lstrip("/")
        if clean.startswith("http://") or clean.startswith("https://"):
            from urllib.parse import urlparse
            path = urlparse(clean).path
            return path.lstrip("/")
        return clean.lstrip("/")

    def upload_file(
        self,
        file_bytes: bytes,
        filename: str,
        content_type: str = "image/jpeg",
        folder: Optional[str] = "avatars",
    ) -> Tuple[str, Optional[str]]:
        client = self._get_client()

        ext = os.path.splitext(filename)[1].lower()
        if not ext:
            ext = ".jpg" if "jpeg" in content_type else ".png"

        object_key = f"{folder or 'avatars'}/{uuid.uuid4().hex[:12]}{ext}"

        client.put_object(
            Bucket=self.bucket_name,
            Key=object_key,
            Body=file_bytes,
            ContentType=content_type,
        )

        # Private documents & letter templates use secure s3:// URI to prevent unintended public exposure
        if folder in ("documents", "letter_templates"):
            return f"s3://{object_key}", object_key

        if self.public_url_prefix:
            prefix = self.public_url_prefix.rstrip("/")
            public_url = f"{prefix}/{object_key}"
        elif self.endpoint_url and "r2.cloudflarestorage.com" in self.endpoint_url:
            public_url = f"https://pub-{self.bucket_name}.r2.dev/{object_key}"
        elif self.region_name and self.region_name.lower() != "auto":
            public_url = f"https://{self.bucket_name}.s3.{self.region_name}.amazonaws.com/{object_key}"
        else:
            public_url = f"https://{self.bucket_name}.s3.amazonaws.com/{object_key}"

        return public_url, object_key

    def delete_file(self, file_identifier: str) -> bool:
        if not file_identifier:
            return False
        try:
            client = self._get_client()
            key = self._extract_key(file_identifier)
            client.delete_object(Bucket=self.bucket_name, Key=key)
            return True
        except Exception:
            return False

    def get_file_bytes(self, file_identifier: str) -> Optional[bytes]:
        if not file_identifier:
            return None
        try:
            client = self._get_client()
            key = self._extract_key(file_identifier)
            res = client.get_object(Bucket=self.bucket_name, Key=key)
            return res["Body"].read()
        except Exception:
            return None

    def get_signed_download_url(
        self, file_identifier: str, expires_in_seconds: int = 900
    ) -> Optional[str]:
        if not file_identifier:
            return None
        try:
            client = self._get_client()
            key = self._extract_key(file_identifier)
            return client.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket_name, "Key": key},
                ExpiresIn=expires_in_seconds,
            )
        except Exception:
            return None

    def file_exists(self, file_identifier: str) -> bool:
        if not file_identifier:
            return False
        try:
            client = self._get_client()
            key = self._extract_key(file_identifier)
            client.head_object(Bucket=self.bucket_name, Key=key)
            return True
        except Exception:
            return False
