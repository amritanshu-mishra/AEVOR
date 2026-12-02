"""Optional SMTP delivery. One-time tokens are shown only to the email recipient."""
import os, smtplib, ssl, json
from urllib.request import Request, urlopen
from email.message import EmailMessage

def configured():
    return bool(os.getenv('AEVOR_ORIGIN') and ((os.getenv('AEVOR_RESEND_KEY') and os.getenv('AEVOR_RESEND_FROM')) or (os.getenv('AEVOR_SMTP_HOST') and os.getenv('AEVOR_SMTP_FROM'))))

def deliver(email,subject,body):
    if not configured(): raise RuntimeError('Email delivery is not configured')
    if os.getenv('AEVOR_RESEND_KEY') and os.getenv('AEVOR_RESEND_FROM'):
        payload=json.dumps({'from':os.environ['AEVOR_RESEND_FROM'],'to':[email],'subject':subject,'text':body}).encode()
        req=Request('https://api.resend.com/emails',data=payload,headers={'Authorization':'Bearer '+os.environ['AEVOR_RESEND_KEY'],'Content-Type':'application/json','User-Agent':'Aevor/1.1'},method='POST')
        with urlopen(req,timeout=10) as response: response.read(4096)
        return
    msg=EmailMessage();msg['From']=os.environ['AEVOR_SMTP_FROM'];msg['To']=email;msg['Subject']=subject;msg.set_content(body)
    host=os.environ['AEVOR_SMTP_HOST'];port=int(os.getenv('AEVOR_SMTP_PORT','587'))
    with smtplib.SMTP(host,port,timeout=10) as smtp:
        smtp.ehlo();smtp.starttls(context=ssl.create_default_context());smtp.ehlo()
        if os.getenv('AEVOR_SMTP_USER'): smtp.login(os.environ['AEVOR_SMTP_USER'],os.environ['AEVOR_SMTP_PASSWORD'])
        smtp.send_message(msg)
