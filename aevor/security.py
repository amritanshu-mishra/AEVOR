"""Password, opaque session and RFC 6238 TOTP primitives."""
import base64, hashlib, hmac, secrets, struct, time

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    key = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=1, maxmem=64*1024*1024)
    return salt + ':' + key.hex()

def password_ok(password, encoded):
    return hmac.compare_digest(password_hash(password, encoded.split(':')[0]), encoded)

def new_totp():
    return base64.b32encode(secrets.token_bytes(20)).decode()

def totp_at(secret, step):
    mac = hmac.new(base64.b32decode(secret), struct.pack('>Q', step), hashlib.sha1).digest()
    offset = mac[-1] & 15
    return f'{(struct.unpack(">I",mac[offset:offset+4])[0] & 0x7fffffff)%1000000:06d}'

def verify_totp(secret, code, last=-1, now=None):
    step = int(time.time() if now is None else now)//30
    for i in (step, step-1, step+1):
        if i > last and hmac.compare_digest(totp_at(secret,i),code):
            return i
    return None

# Use a stable Fernet key for TOTP secrets, separate from database credentials.
import os

def validate_config():
    if (os.getenv('VERCEL') or os.getenv('AEVOR_ENV')=='production') and not os.getenv('AEVOR_TOTP_KEY'):
        raise RuntimeError('AEVOR_TOTP_KEY is required in production')
    if os.getenv('AEVOR_TOTP_KEY'):
        from cryptography.fernet import Fernet
        Fernet(os.environ['AEVOR_TOTP_KEY'].encode())

def seal(value):
    key=os.getenv('AEVOR_TOTP_KEY')
    if not key: return value
    from cryptography.fernet import Fernet
    return 'enc:'+Fernet(key.encode()).encrypt(value.encode()).decode()

def unseal(value):
    if not value.startswith('enc:'): return value
    from cryptography.fernet import Fernet
    return Fernet(os.environ['AEVOR_TOTP_KEY'].encode()).decrypt(value[4:].encode()).decode()
