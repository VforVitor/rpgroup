import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons.tsx';
import { paths } from './router.ts';

/**
 * Dicas e estados vazios: o guia da mesa no ponto em que ele é útil. Cada dica leva à seção do
 * guia na página Ajuda e pode ser fechada; fechada, ela some só neste aparelho (localStorage), e
 * nada disso vai para o servidor.
 */

const STORAGE_PREFIX = 'rpgroup.dica.';

function isDismissed(id: string): boolean {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + id) === '1';
  } catch {
    // Sem acesso ao armazenamento (modo privado de alguns navegadores): a dica aparece.
    return false;
  }
}

function dismiss(id: string) {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + id, '1');
  } catch {
    // Sem armazenamento, a dica some só até a página recarregar.
  }
}

type HintProps = {
  /** Identifica a dica para lembrar que foi fechada. */
  id: string;
  /** A seção do guia (o id do título na página Ajuda), se houver. */
  help?: string;
  children: ReactNode;
};

export function Hint({ id, help, children }: HintProps) {
  const [hidden, setHidden] = useState(() => isDismissed(id));
  if (hidden) return null;
  return (
    <aside className="hint" aria-label="Dica">
      <Icon name="bulb" />
      <p>
        {children}
        {help !== undefined && (
          <>
            {' '}
            <a href={paths.ajuda(help)}>Ver no guia</a>
          </>
        )}
      </p>
      <button
        type="button"
        className="icon-button"
        aria-label="Fechar a dica"
        onClick={() => {
          dismiss(id);
          setHidden(true);
        }}
      >
        <Icon name="close" size={18} />
      </button>
    </aside>
  );
}

type EmptyProps = { icon: IconName; title: string; children: ReactNode };

/** Uma tela ou lista vazia diz o que fazer em seguida, em vez de só dizer que está vazia. */
export function EmptyState({ icon, title, children }: EmptyProps) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={28} />
      </span>
      <p className="empty-title">{title}</p>
      <p className="empty">{children}</p>
    </div>
  );
}
