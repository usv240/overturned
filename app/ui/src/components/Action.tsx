// Every button in the app goes through Action, which requires an info id, so
// no control ships without its "i" (DESIGN.md 12.4). scripts/check-info.mjs
// fails the build if Atlaskit's Button is imported anywhere else.
import type { ReactNode, Ref } from 'react';
import Button from '@atlaskit/button/new';
import { InfoButton } from './InfoButton';
import type { InfoId } from '../copy/info';

type Props = {
  infoId: InfoId;
  children: ReactNode;
  onClick?: () => void;
  appearance?: 'primary' | 'default' | 'subtle' | 'warning' | 'danger';
  isDisabled?: boolean;
  isLoading?: boolean;
  label?: string; // used in the "i" button's name when the visible text is short
  buttonRef?: Ref<HTMLButtonElement>; // lets a dialog choose where focus starts
  infoInHeader?: boolean; // a row action whose "i" sits once in its column header
};

export function Action({ infoId, children, onClick, appearance = 'default', isDisabled, isLoading, label, buttonRef, infoInHeader }: Props) {
  return (
    <span className="action">
      <Button appearance={appearance} onClick={onClick} isDisabled={isDisabled} isLoading={isLoading} ref={buttonRef}>
        {children}{infoInHeader && label ? <span className="sr-only">{label.replace(/^\S+/, '')}</span> : null}
      </Button>
      {!infoInHeader && <InfoButton id={infoId} label={label ?? (typeof children === 'string' ? children : undefined)} />}
    </span>
  );
}
