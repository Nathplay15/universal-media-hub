export function SkeletonRow({ shape = 'poster', count = 8, title = true }: { shape?: 'poster' | 'landscape' | 'square'; count?: number; title?: boolean }) {
  const cls = shape === 'landscape' ? 'wide' : shape === 'square' ? 'square' : '';
  return (
    <section className="section">
      {title && (
        <div className="section-head">
          <div className="skeleton" style={{ width: 170, height: 20, borderRadius: 8 }} />
        </div>
      )}
      <div className="row-scroll" style={{ overflow: 'hidden' }}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className={`card ${cls}`}>
            <div className="card-media skeleton" style={{ animationDelay: `${i * 60}ms` }} />
            <div className="skeleton sk-line" style={{ width: '80%' }} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function SkeletonGrid({ count = 18, shape = 'poster' }: { count?: number; shape?: 'poster' | 'landscape' | 'square' }) {
  const cls = shape === 'landscape' ? 'wide' : shape === 'square' ? 'square' : '';
  return (
    <div className={`grid ${cls}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`card ${cls}`}>
          <div className="card-media skeleton" />
          <div className="skeleton sk-line" style={{ width: '75%' }} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonList({ count = 10 }: { count?: number }) {
  return (
    <div className="list">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="list-item">
          <div className="list-thumb skeleton" />
          <div className="list-body">
            <div className="skeleton" style={{ height: 14, width: '60%', borderRadius: 6 }} />
            <div className="skeleton" style={{ height: 11, width: '35%', borderRadius: 6, marginTop: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
