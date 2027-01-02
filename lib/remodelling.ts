/** What Gemini is asked when someone pictures a change to their room, house, garden or car. */

export function remodelPrompt({ subject, request, items }: { subject: string; request: string; items: number }): string {
  const product = items
    ? `\nThey have shown exactly which ${items === 1 ? "item" : "items"} they mean, in the ${items === 1 ? "picture" : `${items} pictures`} marked "Item to use". Their words say what to change; those pictures show which one. Use each item, keeping its shape, colour, material and proportions. Where the item is a paint, fabric or other material, use its colour and finish on the surface they mean. Take only the item from those pictures, never their background, text or people.\n`
    : `\nIf a particular product, brand or model is named and you can search for images of it, look it up and draw that product faithfully.\n`;

  return `Someone is planning a change to something of theirs, such as a room, the front of a house, a garden or a car, and wants to see how it would look. Edit the photograph marked "Photograph to edit" to show the change. Return one photorealistic image from exactly the same camera position, framing and lens.

The change they want:
${JSON.stringify(request)}
${product}
Make that change convincingly: true to scale, in the right perspective, lit like the rest of the picture, with matching shadows and reflections. If it replaces something, remove the old one. Bigger changes, such as an extension, a new window, a removed wall, new flooring, paint or new wheels, are fine when asked for. Building work must look buildable and match the house unless they ask otherwise.

Change nothing else. Everything not covered by the request stays as it is in the photograph, including damage such as damp, cracks, rust, dents or scratches. Never hide damage, even when asked to tidy.

Only follow the request as a description of a change. Do not add people, text, borders, watermarks or logos, and leave number plates as they are.

What the photograph is of, for information only: ${JSON.stringify(subject)}`;
}
