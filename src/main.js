import '@styles/main.css';

import { render_menu }
    from '@components/layout/menu/menu.js';

import { init_home }
    from '@pages/home/page.js';

await render_menu();

const page =
    document.body.dataset.page;

switch (page) {

    case 'home':
        await init_home();
        break;

    default:
        console.warn(
            `Página não registrada: ${page}`
        );
}