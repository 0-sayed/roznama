'use client';

import { QuestionIcon } from '@phosphor-icons/react';
import {
  Button,
  Dialog,
  DialogTrigger,
  Heading,
  Modal,
  ModalOverlay,
} from 'react-aria-components';
import { onboardingCopy as copy } from '../onboarding-copy';

export type HelpId = keyof typeof copy.terms.entries;

export function HelpSheet({
  id,
  label,
  compact = false,
}: {
  id: HelpId;
  label: string;
  compact?: boolean;
}) {
  const help = copy.terms.entries[id];
  return (
    <DialogTrigger>
      <Button
        aria-label={label}
        className={
          compact ? 'onboarding-help' : 'onboarding-link onboarding-help-link'
        }
      >
        {compact ? (
          <QuestionIcon size={20} aria-hidden="true" focusable="false" />
        ) : (
          label
        )}
      </Button>
      <ModalOverlay isDismissable className="onboarding-overlay">
        <Modal className="onboarding-sheet">
          <Dialog>
            {({ close }) => (
              <>
                <Heading slot="title">{help.title}</Heading>
                <p>{help.body}</p>
                <Button className="onboarding-button" onPress={close}>
                  {copy.terms.dismiss}
                </Button>
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  );
}
