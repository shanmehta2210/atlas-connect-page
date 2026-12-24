/** The icon names older Atlas versions stored, as Atlas's `resolveWidgetIcon` maps them. */
import type { WidgetIcon } from './widgetIcons';

const LEGACY_WIDGET_ICONS: Readonly<Record<string, WidgetIcon>> = { timer: 'hourglass', book: 'spellbook', hand: 'strength' };

/** A received icon name as Atlas stores it: legacy names mapped, every other name passed through (unknown ones draw as Atlas's default). */
export function widgetIconName(icon: string): WidgetIcon {
  return Object.hasOwn(LEGACY_WIDGET_ICONS, icon) ? LEGACY_WIDGET_ICONS[icon]! : (icon as WidgetIcon);
}
