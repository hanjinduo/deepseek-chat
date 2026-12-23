from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from pymysql._auth import sha2_rsa_encrypt


def test_mysql_sha2_auth_can_encrypt_password():
    """MySQL 8.4 默认 caching_sha2_password 认证需要 cryptography 才能完成 RSA 加密。"""
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    encrypted = sha2_rsa_encrypt(b"secret123", b"1234567890123456", pem)
    assert encrypted
