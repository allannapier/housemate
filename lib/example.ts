/** A made-up living room, drawn, with three changes already tried. It calls nothing. */
import type { Product, Project, Version } from "./projects";

export const EXAMPLE_ID = "example";

const art = (name: string) => `/example/${name}.svg`;
const picture = (name: string) => ({ id: `ex-${name}`, url: art(name) });

/** Not a real product, so there is nothing to buy: the list offers to find one like it. */
const made = (title: string, price: number, shop: string, image: string): Product => ({
  id: `ex-${image}`,
  title,
  price,
  currency: "GBP",
  shop,
  image: art(image),
  url: "",
});

const sage = made("Soft sage wall paint", 38, "brushandco.example", "item-paint");
const sofa = made("Marlow corner sofa", 899, "oakfield.example", "item-sofa");

const version = (id: string, from: string, name: string, request: string, items: Version["items"]): Version => ({
  ...picture(id),
  from,
  name,
  request,
  items,
});

export const exampleProject = (): Project => ({
  id: EXAMPLE_ID,
  name: "Living room",
  what: "a living room",
  ideas: ["Paint the walls sage green", "New sofa", "Lay light oak flooring", "Tidy it up"],
  photo: picture("original"),
  versions: [
    version("sage", "", "Sage walls", "Paint the walls soft sage", [{ name: sage.title, product: sage }]),
    version("sofa", "ex-sage", "New sofa", "Swap the sofa for a green corner sofa", [{ name: sofa.title, product: sofa }]),
    version("oak", "ex-sofa", "Oak floor", "Lay a light oak floor", [{ name: "Light oak floor" }]),
  ],
  shown: "ex-oak",
});

/** The drawing to show beside an item that has no picture of its own. */
export const exampleThumb = (name: string) => (name === "Light oak floor" ? art("item-floor") : undefined);
