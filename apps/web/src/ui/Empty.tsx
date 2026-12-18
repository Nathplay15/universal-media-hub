import type { ReactNode } from 'react';
import { Icon } from './icons';

export function Empty({ icon = 'sparkles', title, text, children }: { icon?: string; title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty fade-in">
      <div className="empty-ico">
        <Icon name={icon} size={38} strokeWidth={1.7} />
      </div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function Notice({ kind = 'err', children, actions }: { kind?: 'err' | 'info' | 'ok'; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`notice ${kind === 'err' ? '' : kind}`}>
      <Icon name={kind === 'ok' ? 'check-circle' : kind === 'info' ? 'info' : 'alert'} size={20} />
      <div style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
        {children}
        {actions && <div className="actions">{actions}</div>}
      </div>
    </div>
  );
}
