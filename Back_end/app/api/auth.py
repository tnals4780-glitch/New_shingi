import hashlib
import hmac
import secrets


def password_digest(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return salt + ':' + digest.hex()


def password_matches(password, digest):
    return hmac.compare_digest(password_digest(password, digest.split(':', 1)[0]), digest)
