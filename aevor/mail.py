"""Optional SMTP delivery. One-time tokens are shown only to the email recipient."""
import os, smtplib, ssl
from email.message import EmailMessage

def configured():
    return bool(os.getenv('AEVOR_SMTP_HOST') and os.getenv('AEVOR_SMTP_FROM') and os.getenv('AEVOR_ORIGIN'))

def deliver(email,subject,body):
    if not configured(): raise RuntimeError('Email delivery is not configured')
    msg=EmailMessage();msg['From']=os.environ['AEVOR_SMTP_FROM'];msg['To']=email;msg['Subject']=subject;msg.set_content(body)
    host=os.environ['AEVOR_SMTP_HOST'];port=int(os.getenv('AEVOR_SMTP_PORT','587'))
    with smtplib.SMTP(host,port,timeout=10) as smtp:
        smtp.ehlo();smtp.starttls(context=ssl.create_default_context());smtp.ehlo()
        if os.getenv('AEVOR_SMTP_USER'): smtp.login(os.environ['AEVOR_SMTP_USER'],os.environ['AEVOR_SMTP_PASSWORD'])
        smtp.send_message(msg)
