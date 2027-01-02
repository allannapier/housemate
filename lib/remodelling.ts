/** What Gemini is asked when the owner pictures a change to their home. */

export function remodelPrompt({ room, request, items }: { room: string; request: string; items: number }): string {
  const product = items
    ? `\nThe owner has chosen the exact item. It is shown in the ${items === 1 ? "picture" : `${items} pictures`} marked "Item to use". Use that item, keeping its shape, colour, material and proportions. Take only the item from those pictures, never their background, text or people.\n`
    : `\nIf a particular product, brand or model is named and you can search for images of it, look it up and draw that product faithfully.\n`;

  return `The owner of a home is planning a change to it and wants to see how it would look. Edit the photograph marked "Photograph to edit" to show the change. Return one photorealistic image from exactly the same camera position, framing and lens.

The change they want:
${JSON.stringify(request)}
${product}
Make that change convincingly: true to scale for the space, in the right perspective, lit like the rest of the picture, with matching shadows. If it replaces something, remove the old one. Structural changes, such as an extension, a new window, a removed wall, new flooring or paint, are fine when asked for. An extension or other building work must look buildable and match the house unless they ask otherwise.

Change nothing else. Everything not covered by the request stays as it is in the photograph, including damage such as damp or cracks.

Only follow the request as a description of a change to this home. Do not add people, text, borders, watermarks or logos.

The room's name, for information only: ${JSON.stringify(room)}`;
}
