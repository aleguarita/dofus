export async function loadComponent(
    containerId,
    componentPath
) {
    const container =
        document.getElementById(containerId);

    const response =
        await fetch(componentPath);

    const html =
        await response.text();

    const template =
        document.createElement('template');

    template.innerHTML = html;

    container.replaceChildren();

    container.append(
        template.content.cloneNode(true)
    );
}