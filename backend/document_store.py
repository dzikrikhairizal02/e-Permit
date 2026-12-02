import os
import re
from pathlib import Path
from typing import Protocol


_OBJECT_KEY_PATTERN = re.compile(r"^[0-9a-f]{32}\.(pdf|jpg|jpeg|png)$")


class DocumentStore(Protocol):
    def save(self, key: str, content: bytes, content_type: str) -> None: ...

    def delete(self, key: str) -> None: ...

    def local_path(self, key: str) -> Path | None: ...

    def signed_download_url(self, key: str, file_name: str, content_type: str) -> str | None: ...


class DocumentStorageError(Exception):
    pass


def _validate_key(key: str) -> str:
    if not _OBJECT_KEY_PATTERN.fullmatch(key):
        raise ValueError("Invalid generated document key.")
    return key


class LocalDocumentStore:
    def __init__(self, base_path: str | Path):
        self.base_path = Path(base_path).resolve()
        self.base_path.mkdir(parents=True, exist_ok=True)

    def local_path(self, key: str) -> Path:
        path = (self.base_path / _validate_key(key)).resolve()
        if path.parent != self.base_path:
            raise ValueError("Document path escapes storage root.")
        return path

    def save(self, key: str, content: bytes, content_type: str) -> None:
        del content_type
        with self.local_path(key).open("xb") as document:
            document.write(content)

    def delete(self, key: str) -> None:
        self.local_path(key).unlink(missing_ok=True)

    def signed_download_url(self, key: str, file_name: str, content_type: str) -> None:
        del key, file_name, content_type
        return None


class S3DocumentStore:
    def __init__(self):
        import boto3
        from botocore.exceptions import BotoCoreError, ClientError

        bucket = os.environ.get("S3_BUCKET", "").strip()
        if not bucket:
            raise RuntimeError("S3_BUCKET is required when DOCUMENT_STORAGE_BACKEND=s3.")
        endpoint = os.environ.get("S3_ENDPOINT_URL") or None
        region = os.environ.get("S3_REGION") or None
        self.bucket = bucket
        self.client = boto3.client("s3", endpoint_url=endpoint, region_name=region)
        self._storage_errors = (BotoCoreError, ClientError)

    def local_path(self, key: str) -> None:
        del key
        return None

    def save(self, key: str, content: bytes, content_type: str) -> None:
        try:
            self.client.put_object(
                Bucket=self.bucket,
                Key=_validate_key(key),
                Body=content,
                ContentType=content_type,
                ServerSideEncryption=os.environ.get("S3_SERVER_SIDE_ENCRYPTION", "AES256"),
            )
        except self._storage_errors as exc:
            raise DocumentStorageError("S3 object upload failed.") from exc

    def delete(self, key: str) -> None:
        try:
            self.client.delete_object(Bucket=self.bucket, Key=_validate_key(key))
        except self._storage_errors as exc:
            raise DocumentStorageError("S3 object deletion failed.") from exc

    def signed_download_url(self, key: str, file_name: str, content_type: str) -> str:
        try:
            return self.client.generate_presigned_url(
                "get_object",
                Params={
                    "Bucket": self.bucket,
                    "Key": _validate_key(key),
                    "ResponseContentDisposition": f'attachment; filename="{file_name}"',
                    "ResponseContentType": content_type,
                },
                ExpiresIn=60,
            )
        except self._storage_errors as exc:
            raise DocumentStorageError("S3 download URL generation failed.") from exc


def create_document_store() -> DocumentStore:
    backend = os.environ.get("DOCUMENT_STORAGE_BACKEND", "local").strip().casefold()
    if backend == "local":
        default_path = Path(__file__).parent / "uploads"
        return LocalDocumentStore(os.environ.get("DOCUMENT_STORAGE_PATH", str(default_path)))
    if backend == "s3":
        return S3DocumentStore()
    raise RuntimeError("DOCUMENT_STORAGE_BACKEND must be either 'local' or 's3'.")
