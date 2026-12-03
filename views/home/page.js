import { load_view } from '@utils/load_view.js';

export async function init_home() {
    await load_view(
        'main_content',
        `${import.meta.env.BASE_URL}views/home/content.html`
    );
}