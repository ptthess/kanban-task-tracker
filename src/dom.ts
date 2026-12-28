export function requireElement(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required element #${id} was not found`);
  }
  return el;
}

export function requireInput(id: string): HTMLInputElement {
  return requireElement(id) as HTMLInputElement;
}

export function requireSelect(id: string): HTMLSelectElement {
  return requireElement(id) as HTMLSelectElement;
}

export function requireTextArea(id: string): HTMLTextAreaElement {
  return requireElement(id) as HTMLTextAreaElement;
}

export function requireButton(id: string): HTMLButtonElement {
  return requireElement(id) as HTMLButtonElement;
}

export function element(tag: string, className = '', text = ''): HTMLElement {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
