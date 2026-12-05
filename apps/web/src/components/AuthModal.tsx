import React, { useRef, useState } from 'react';
import { useModalFocus } from '../lib/useModalFocus';
import { useCampaignStore } from '../store/useCampaignStore';

export function AuthModal() {
  const authModalOpen = useCampaignStore((s) => s.authModalOpen);
  const apiAvailable = useCampaignStore((s) => s.apiAvailable);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const login = useCampaignStore((s) => s.login);
  const register = useCampaignStore((s) => s.register);
  const useLocalOffline = useCampaignStore((s) => s.useLocalOffline);
  const closeAuthModal = useCampaignStore((s) => s.closeAuthModal);

  const demoEnabled =
    import.meta.env.VITE_DEMO_MODE === 'true' ||
    (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');
  const registrationEnabled =
    import.meta.env.VITE_ALLOW_REGISTRATION === 'true' ||
    (import.meta.env.DEV && import.meta.env.VITE_ALLOW_REGISTRATION !== 'false');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(demoEnabled ? 'admin@ogsmt.local' : '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const cardRef = useRef<HTMLDivElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  useModalFocus(cardRef, authModalOpen);

  if (!authModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await login(email, password)
          : await register({ email, name, password, department });
      if (!res.ok) setError(res.message);
    } catch {
      setError('暂时无法连接云端，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  };

  const chooseDemoAccount = (demoEmail: string) => {
    setEmail(demoEmail);
    setError('');
    passwordRef.current?.focus();
  };

  return (
    <div className="auth-backdrop" role="presentation">
      <div ref={cardRef} className="auth-card" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <header className="auth-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="product-mark" aria-hidden="true" />
            <h2 id="auth-title">{mode === 'login' ? '登录战役解码台 · OGSM-T' : '注册战役解码台账号'}</h2>
          </div>
          {currentUser && (
            <button type="button" className="button icon-button" onClick={closeAuthModal}>
              关闭
            </button>
          )}
        </header>

        {registrationEnabled && (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              className={`button small${mode === 'login' ? ' primary' : ' quiet'}`}
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              账号登录
            </button>
            <button
              type="button"
              role="tab"
              className={`button small${mode === 'register' ? ' primary' : ' quiet'}`}
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              注册新成员
            </button>
          </div>
        )}

        <form className="form-grid" onSubmit={handleSubmit}>
          {error && <div className="form-error" role="alert">{error}</div>}
          <label className="field wide">
            <span>邮箱 *</span>
            <input
              type="email"
              autoComplete="username"
              data-dialog-initial-focus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          {mode === 'register' && (
            <>
              <label className="field">
                <span>姓名 *</span>
                <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
              </label>
              <label className="field">
                <span>所属部门</span>
                <input
                  value={department}
                  placeholder="如：集团战略部"
                  onChange={(e) => setDepartment(e.target.value)}
                />
              </label>
            </>
          )}
          <label className="field wide">
            <span>密码 *</span>
            <input
              ref={passwordRef}
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              minLength={6}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <div className="wide" style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button type="submit" className="button primary" disabled={submitting} style={{ flex: 1 }}>
              {submitting ? '处理中…' : mode === 'login' ? '登录' : '注册并进入'}
            </button>
            <button type="button" className="button quiet" title="数据仅保存在当前浏览器" onClick={useLocalOffline}>
              本地离线模式
            </button>
          </div>
        </form>

        {apiAvailable && demoEnabled && mode === 'login' && (
          <div className="auth-demos">
            <p className="work-note">选择演示账号后，输入启动 API 时配置的演示密码。</p>
            <div className="auth-demo-row">
              <button
                type="button"
                className="button small"
                disabled={submitting}
                onClick={() => chooseDemoAccount('admin@ogsmt.local')}
              >
                主帅 · 陈然（Admin）
              </button>
              <button
                type="button"
                className="button small"
                disabled={submitting}
                onClick={() => chooseDemoAccount('bp@ogsmt.local')}
              >
                战略 BP · 林静
              </button>
              <button
                type="button"
                className="button small"
                disabled={submitting}
                onClick={() => chooseDemoAccount('owner@ogsmt.local')}
              >
                负责人 · 王磊
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
