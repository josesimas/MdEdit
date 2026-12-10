export interface LinkInput {
  text: string;
  url: string;
}

/** Asks for a link's text and URL. Resolves to `null` when cancelled. */
export function askForLink(initial: LinkInput): Promise<LinkInput | null> {
  const dialog = document.getElementById('link-dialog') as HTMLDialogElement;
  const text = document.getElementById('link-text') as HTMLInputElement;
  const url = document.getElementById('link-url') as HTMLInputElement;
  const cancel = document.getElementById('link-cancel') as HTMLButtonElement;
  const form = dialog.querySelector('form')!;

  text.value = initial.text;
  url.value = initial.url;

  return new Promise((resolve) => {
    let result: LinkInput | null = null;
    const onSubmit = (event: Event) => {
      event.preventDefault();
      const href = url.value.trim();
      if (!href) {
        url.focus();
        return;
      }
      result = { text: text.value.trim() || href, url: href };
      dialog.close();
    };
    const onCancel = () => dialog.close();
    const onClose = () => {
      form.removeEventListener('submit', onSubmit);
      cancel.removeEventListener('click', onCancel);
      dialog.removeEventListener('close', onClose);
      resolve(result);
    };
    form.addEventListener('submit', onSubmit);
    cancel.addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
    (initial.text && !initial.url ? url : text).focus();
  });
}
