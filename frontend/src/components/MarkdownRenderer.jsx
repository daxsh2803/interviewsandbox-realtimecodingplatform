import React from 'react';

const renderInlineMarkdown = (text) => {
  const tokens = String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          style={{
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            padding: '0.1rem 0.35rem',
            borderRadius: '4px',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.84em',
            color: 'var(--text-primary)'
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return <em key={i}>{tok.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
};

export const MarkdownRenderer = ({ content, emptyText = 'No content provided.' }) => {
  if (!content || !String(content).trim()) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem', fontStyle: 'italic' }}>
        {emptyText}
      </div>
    );
  }

  const blocks = String(content).replace(/\r\n/g, '\n').split(/```/);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.92rem', lineHeight: 1.6 }}>
      {blocks.map((block, bIdx) => {
        if (bIdx % 2 === 1) {
          const codeBody = block.replace(/^[a-zA-Z0-9_+-]*\n/, '');
          return (
            <pre
              key={bIdx}
              style={{
                margin: '0.2rem 0',
                padding: '0.65rem 0.85rem',
                borderRadius: '6px',
                backgroundColor: 'var(--bg-code)',
                border: '1px solid var(--border-subtle)',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.82rem',
                lineHeight: 1.55,
                overflowX: 'auto',
                color: 'var(--text-primary)'
              }}
            >
              <code>{codeBody}</code>
            </pre>
          );
        }

        const lines = block.split('\n');
        return (
          <div key={bIdx} style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} style={{ height: '0.2rem' }} />;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lIdx} style={{ margin: '0.3rem 0 0', fontSize: '0.98rem', color: 'var(--text-main)' }}>
                    {renderInlineMarkdown(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lIdx} style={{ margin: '0.35rem 0 0', fontSize: '1.08rem', color: 'var(--text-main)' }}>
                    {renderInlineMarkdown(trimmed.slice(3))}
                  </h3>
                );
              }
              if (trimmed.startsWith('# ')) {
                return (
                  <h2 key={lIdx} style={{ margin: '0.4rem 0 0', fontSize: '1.2rem', color: 'var(--text-main)' }}>
                    {renderInlineMarkdown(trimmed.slice(2))}
                  </h2>
                );
              }
              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={lIdx} style={{ paddingLeft: '1rem', color: 'var(--text-main)' }}>
                    &bull; {renderInlineMarkdown(trimmed.slice(2))}
                  </div>
                );
              }
              const orderedMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
              if (orderedMatch) {
                return (
                  <div key={lIdx} style={{ paddingLeft: '1rem', color: 'var(--text-main)' }}>
                    <span style={{ color: 'var(--text-muted)', marginRight: '0.35rem' }}>{orderedMatch[1]}.</span>
                    {renderInlineMarkdown(orderedMatch[2])}
                  </div>
                );
              }
              return (
                <div key={lIdx} style={{ color: 'var(--text-main)' }}>
                  {renderInlineMarkdown(line)}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
