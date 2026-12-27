// Win/Super используется системными сочетаниями, включая снимок экрана.
// Командный модификатор Meta заменяет Ctrl только на Mac.
export const commandKey=event=>!event.altKey&&(event.metaKey?!event.ctrlKey&&/^Mac/.test(navigator.platform):event.ctrlKey);
