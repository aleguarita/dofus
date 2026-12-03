import { loadComponent }
    from '@utils/loadComponent.js';

export async function renderMenu() {
    await loadComponent(
        'menu',
        `${import.meta.env.BASE_URL}src/components/layout/menu/menu.html`
    );
}