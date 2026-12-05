import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useT } from '../i18n';
import { createQrRequest, pollQrRequest } from '../qrApi';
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
        const created = await createQrRequest('tv', 'YFitops Samsung TV', controller.signal);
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

  const message = status === 'loading' ? t('login.qrCreating')
    : status === 'pending' ? t('login.qrPending')
      : status === 'approved' ? t('login.qrApproved')
        : status === 'rejected' ? t('login.qrRejected')
          : status === 'expired' ? t('login.qrExpired')
            : error || t('login.qrError');

  return (
    <div style={styles.wrap}>
      {request?.qrPayload && (
        <div style={styles.code}>
          <QRCodeSVG
            value={typeof request.qrPayload === 'string' ? request.qrPayload : JSON.stringify(request.qrPayload)}
            size={210}
            level="H"
            imageSettings={{ src: logo, width: 46, height: 46, excavate: true }}
          />
        </div>
      )}
      <p style={styles.message}>{message}</p>
      {request?.expiresAt && status === 'pending' && (
        <p style={styles.expiry}>{t('login.qrExpires', new Date(request.expiresAt).toLocaleTimeString())}</p>
      )}
      <button type="button" autoFocus style={styles.cancel} onClick={onCancel}>{t('login.qrCancel')}</button>
    </div>
  );
}

const styles = {
  wrap: { minHeight: 350, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' },
  code: { padding: 12, borderRadius: 12, background: '#fff' },
  message: { margin: 0, color: 'var(--text-muted)', fontSize: 17, lineHeight: 1.5 },
  expiry: { margin: 0, color: 'var(--text-dim)', fontSize: 13 },
  cancel: { background: 'var(--bg3)', color: 'var(--text)', border: '1px solid var(--border-strong)', borderRadius: 12, padding: '14px 28px', fontSize: 17, fontWeight: 700, cursor: 'pointer' },
};
