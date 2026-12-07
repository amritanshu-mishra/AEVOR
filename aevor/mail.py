"""Optional SMTP delivery. One-time tokens are shown only to the email recipient."""
import os, smtplib, ssl, json
from urllib.request import Request, urlopen
from email.message import EmailMessage

def value(key): return os.getenv(key,'').strip()

def resend_key(): return value('AEVOR_RESEND_KEY') or value('RESEND_API_KEY')
def resend_from(): return value('AEVOR_RESEND_FROM') or value('RESEND_FROM')

def configured():
    return bool(value('AEVOR_ORIGIN') and ((resend_key() and resend_from()) or (value('AEVOR_SMTP_HOST') and value('AEVOR_SMTP_FROM'))))

def diagnostics():
    missing=[]
    if not value('AEVOR_ORIGIN'): missing.append('AEVOR_ORIGIN')
    if not (value('AEVOR_SMTP_HOST') and value('AEVOR_SMTP_FROM')):
        if not resend_key(): missing.append('AEVOR_RESEND_KEY')
        if not resend_from(): missing.append('AEVOR_RESEND_FROM')
    return {'ready':configured(),'missing':missing,'provider':'resend' if resend_key() and resend_from() else 'smtp' if value('AEVOR_SMTP_HOST') and value('AEVOR_SMTP_FROM') else None,'testing_sender':resend_from().endswith('@resend.dev>') or resend_from().endswith('@resend.dev')}

def deliver(email,subject,body):
    if not configured(): raise RuntimeError('Email delivery is not configured')
    if resend_key() and resend_from():
        payload=json.dumps({'from':resend_from(),'to':[email],'subject':subject,'text':body}).encode()
        req=Request('https://api.resend.com/emails',data=payload,headers={'Authorization':'Bearer '+resend_key(),'Content-Type':'application/json','User-Agent':'Aevor/1.4'},method='POST')
        with urlopen(req,timeout=10) as response: response.read(4096)
        return
    msg=EmailMessage();msg['From']=os.environ['AEVOR_SMTP_FROM'];msg['To']=email;msg['Subject']=subject;msg.set_content(body)
    host=os.environ['AEVOR_SMTP_HOST'];port=int(os.getenv('AEVOR_SMTP_PORT','587'))
    with smtplib.SMTP(host,port,timeout=10) as smtp:
        smtp.ehlo();smtp.starttls(context=ssl.create_default_context());smtp.ehlo()
        if os.getenv('AEVOR_SMTP_USER'): smtp.login(os.environ['AEVOR_SMTP_USER'],os.environ['AEVOR_SMTP_PASSWORD'])
        smtp.send_message(msg)
