import { Check, ChevronRight, X } from 'lucide-react';
import { ContextMenu, Dialog, DropdownMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { dismiss, useToasts } from '@app/store/toasts';
import { Button, IconButton } from './controls';

export function Modal({ open, onClose, title, description, children, footer, wide }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className={`dialog ${wide ? 'dialog-wide' : ''}`} {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => {
            // The dialog itself takes the focus unless a control asked for it;
            // focusing the close button would open with its tooltip showing.
            const box = e.currentTarget as HTMLElement;
            e.preventDefault();
            if (!box.contains(document.activeElement)) box.focus();
          }}>
          <header>
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description && <Dialog.Description>{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><IconButton label="Close" icon={<X size={16} />} side="left" /></Dialog.Close>
          </header>
          <div className="dialog-body">{children}</div>
          {footer && <footer>{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type MenuEntry =
  | { kind?: 'item'; label: string; icon?: ReactNode; shortcut?: string; run: () => void; disabled?: boolean; danger?: boolean; checked?: boolean }
  | { kind: 'separator' }
  | { kind: 'label'; label: string }
  | { kind: 'custom'; id: string; content: ReactNode }
  | { kind: 'submenu'; label: string; items: MenuEntry[]; disabled?: boolean };

type Parts = typeof DropdownMenu | typeof ContextMenu;

function Entries({ items, parts }: { items: MenuEntry[]; parts: Parts }) {
  // The two Radix menus share these parts; one set of names keeps them alike.
  const P = parts as typeof DropdownMenu;
  return items.map((item, i) => {
    if (item.kind === 'separator') return <P.Separator key={i} className="menu-separator" />;
    if (item.kind === 'label') return <P.Label key={i} className="menu-label">{item.label}</P.Label>;
    if (item.kind === 'custom') return <div key={item.id} className="menu-custom">{item.content}</div>;
    if (item.kind === 'submenu') {
      return (
        <P.Sub key={i}>
          <P.SubTrigger className="menu-item" disabled={item.disabled}><div>{item.label}</div><ChevronRight size={14} /></P.SubTrigger>
          <P.Portal><P.SubContent className="menu" collisionPadding={8}><Entries items={item.items} parts={parts} /></P.SubContent></P.Portal>
        </P.Sub>
      );
    }
    if (item.checked !== undefined) {
      return (
        <P.CheckboxItem key={i} className="menu-item" checked={item.checked} disabled={item.disabled} onSelect={item.run}>
          <span className="menu-check">{item.checked && <Check size={14} aria-hidden />}</span>
          <div>{item.label}</div>
        </P.CheckboxItem>
      );
    }
    return (
      <P.Item key={i} className={`menu-item ${item.danger ? 'menu-danger' : ''}`} disabled={item.disabled} onSelect={item.run}>
        {item.icon}
        <div>{item.label}</div>
        {item.shortcut && <kbd>{item.shortcut}</kbd>}
      </P.Item>
    );
  });
}

export function MenuButton({ trigger, items, align = 'start' }: { trigger: ReactNode; items: MenuEntry[]; align?: 'start' | 'end' }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align={align} sideOffset={5} collisionPadding={8}><Entries items={items} parts={DropdownMenu} /></DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function RightClickMenu({ children, items, onOpen }: { children: ReactNode; items: MenuEntry[]; onOpen?: () => void }) {
  return (
    <ContextMenu.Root onOpenChange={(open) => { if (open) onOpen?.(); }}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="menu" collisionPadding={8}><Entries items={items} parts={ContextMenu} /></ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="toasts" role="region" aria-label="Messages" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <p>{t.message}</p>
          {t.action && <Button variant="quiet" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</Button>}
          <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}
