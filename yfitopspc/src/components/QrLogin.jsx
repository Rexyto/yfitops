import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useT } from '../i18n';
import { createQrRequest, pollQrRequest } from '../qrApi';
import { getPcDeviceName } from '../deviceInfo';
import logo from '../../public/logo.png';

export default function QrLogin({ onLogin, onCancel }) {
  const t = useT();
  const [request, setRequest] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let timeout;
    const controller = new AbortController();

    const poll = async (created) => {
      try {
        const result = await pollQrRequest(created.requestId, created.requestSecret, controller.signal);
        if (!active) return;
        if (result.status === 'pending') {
          setStatus('pending');
          timeout = setTimeout(() => poll(created), 2500);
          return;
        }
        if (result.status === 'approved') {
          if (!result.token) throw new Error(t('login.qrMissingToken'));
          setStatus('approved');
          await onLogin(result.token, result.username || '', result.role);
          return;
        }
        if (result.status === 'rejected' || result.status === 'expired') {
          setStatus(result.status);
          return;
        }
        throw new Error(t('login.qrError'));
      } catch (pollError) {
        if (active && pollError.name !== 'AbortError') {
          setError(pollError.message || t('login.qrError'));
          setStatus('error');
        }
      }
    };

    (async () => {
      try {
        const created = await createQrRequest('pc', await getPcDeviceName(), controller.signal);
        if (!active) return;
        if (!created.requestId || !created.requestSecret || !created.qrPayload) {
          throw new Error(t('login.qrError'));
        }
        setRequest(created);
        setStatus('pending');
        timeout = setTimeout(() => poll(created), 1500);
      } catch (createError) {
        if (active && createError.name !== 'AbortError') {
          setError(createError.message || t('login.qrError'));
          setStatus('error');
        }
      }
    })();

    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [onLogin]);

  return (
    <div className="login-qr">
      {request?.qrPayload && (
        <div className="login-qr-code">
          <QRCodeSVG
            value={typeof request.qrPayload === 'string' ? request.qrPayload : JSON.stringify(request.qrPayload)}
            size={210}
            level="H"
            imageSettings={{ src: logo, width: 46, height: 46, excavate: true }}
          />
        </div>
      )}
      <p className="login-qr-message">
        {status === 'loading' ? t('login.qrCreating')
          : status === 'pending' ? t('login.qrPending')
            : status === 'approved' ? t('login.qrApproved')
              : status === 'rejected' ? t('login.qrRejected')
                : status === 'expired' ? t('login.qrExpired')
                  : error || t('login.qrError')}
      </p>
      {request?.expiresAt && status === 'pending' && (
        <p className="login-qr-expiry">{t('login.qrExpires', new Date(request.expiresAt).toLocaleTimeString())}</p>
      )}
      <button type="button" className="login-qr-cancel" onClick={onCancel}>{t('login.qrCancel')}</button>
    </div>
  );
}
