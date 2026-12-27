// online-client/peopleRow.mts
/**
 * Whoever the heroes meet in the picture of a place (`PlayerPicture.people`), large over the heroes' own portraits: their
 * art in its ring and their name, "???" until the GM tells it. They come in and go one by one. Text only, never markup.
 */
import type { DecodedImage } from '../src/app/online/assets/AssetLoader';
import type { PlayerPerson } from '../src/app/online/scene/sceneTypes';
import { prefersReducedMotion } from '../src/app/online/view/motion';
import { drawArt } from './artCanvas.mts';

export interface PeopleRowOptions {
  list: HTMLElement;
  images(assetId: string): DecodedImage | null;
}

interface Person { item: HTMLElement; art: HTMLCanvasElement; name: HTMLElement; drawn: DecodedImage | null; framed: boolean | null }

const ART_PIXELS = 480;
export const PERSON_OUT_MS = 350;

export class PeopleRow {
  private readonly shown = new Map<string, Person>();

  constructor(private readonly options: PeopleRowOptions) {}

  update(people: readonly PlayerPerson[]): void {
    for (const [id, person] of this.shown) {
      if (people.some((each) => each.id === id)) continue;
      this.shown.delete(id);
      this.leave(person.item);
    }
    const { list } = this.options;
    for (const each of people) {
      let person = this.shown.get(each.id);
      if (!person) {
        this.shown.set(each.id, person = this.make());
        list.append(person.item);
      }
      this.draw(person, each);
    }
    // The more there are, the smaller each stands.
    list.style.setProperty('--people', String(Math.max(1, people.length)));
  }

  clear(): void {
    this.shown.clear();
    this.options.list.replaceChildren();
  }

  private make(): Person {
    const doc = this.options.list.ownerDocument;
    const item = doc.createElement('li');
    item.className = 'person';
    const art = doc.createElement('canvas');
    art.className = 'person-art';
    art.setAttribute('aria-hidden', 'true');
    const name = doc.createElement('span');
    name.className = 'person-name';
    item.append(art, name);
    return { item, art, name, drawn: null, framed: null };
  }

  private draw(person: Person, { image: asset, name, ring }: PlayerPerson): void {
    const framed = ring !== null;
    const image = asset === null ? null : this.options.images(asset);
    if (image && (image !== person.drawn || framed !== person.framed) && drawArt(person.art, image, framed, ART_PIXELS)) {
      person.drawn = image;
      person.framed = framed;
    }
    person.art.classList.toggle('is-framed', framed);
    person.item.style.setProperty('--ring', ring ?? 'transparent');
    if (person.name.textContent !== name) {
      const told = person.name.textContent !== '';
      person.name.textContent = name;
      // A name that is told comes up anew, so nobody misses it.
      if (told && !prefersReducedMotion() && typeof person.name.animate === 'function') person.name.animate([{ opacity: 0, letterSpacing: '0.3em' }, { opacity: 1, letterSpacing: '0.02em' }], { duration: 1_100, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }
    person.name.hidden = !name;
  }

  private leave(item: HTMLElement): void {
    item.classList.add('is-leaving');
    window.setTimeout(() => item.remove(), PERSON_OUT_MS);
  }
}
