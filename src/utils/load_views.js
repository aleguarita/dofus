export async function load_view(
    container_id,
    view_path
) {
    const container =
        document.getElementById(container_id);

    if (!container) {
        console.error(
            `Container não encontrado: ${container_id}`
        );
        return;
    }

    const response =
        await fetch(view_path);

    if (!response.ok) {
        throw new Error(
            `Falha ao carregar view: ${view_path}`
        );
    }

    const html =
        await response.text();

    const template =
        document.createElement('template');

    template.innerHTML = html;

    container.replaceChildren(
        template.content.cloneNode(true)
    );
}