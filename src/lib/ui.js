import {
  Activity, AirVent, AlarmClock, AlignCenter, AlignLeft, AlignRight, Apple, ArrowDown, ArrowDownUp,
  ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, ArrowUpDown, ArrowUpNarrowWide, ArrowUpRight, ArrowDownWideNarrow,
  AtSign, Atom, Award, Baby, Backpack, BadgeEuro, BadgePercent, Ban, Banknote, Barcode, Battery,
  BatteryCharging, BedDouble, Beer, Bell, BellRing, Bike, Binary, Bold, BookA, BookOpen,
  BookOpenCheck, Bookmark, Box, Boxes, Braces, Brackets, Brain, Briefcase, Brush, Bug, Bus, Cake,
  Calculator, CalendarCheck, CalendarClock, CalendarDays, CalendarPlus, CalendarRange, Camera, Candy,
  Car, Carrot, CaseLower, CaseUpper, Cat, ChartBar, ChartColumn, ChartLine, ChartPie, ChartSpline,
  Check, CheckCheck, ChefHat, Cherry, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle,
  CircleAlert, CircleCheck, CircleDot, CircleHelp, CircleMinus, CirclePlus, CircleX, Clapperboard,
  ClipboardCheck, ClipboardCopy, ClipboardList, Clock, Cloud, CloudDownload, CloudDrizzle, CloudFog, CloudLightning, CloudOff,
  CloudRain, CloudSnow, CloudSun, Clover, Code, CodeXml, Coffee, Coins, Combine, Compass, Component,
  Cone, Contact, Contrast, Cookie, CookingPot, Copy, CreditCard, Crop, Crosshair, Crown, Cylinder,
  Database, Dice1, Dice2, Dice3, Dice4, Dice5, Dice6, Dices, Download, DraftingCompass, Drama, Droplets,
  Dumbbell, Earth, Egg, Ellipsis, Eraser, Euro, ExternalLink, Eye, EyeOff, Fan, Feather, FileArchive,
  FileCheck, FileClock, FileCode, FileDown, FileImage, FileJson, FileMinus, FilePenLine, FilePlus,
  FileLock, FileLock2, FileSearch, FileSpreadsheet, FileText, FileType, FileUp, FileWarning, Files, Film, Filter, Fingerprint, Fish, Flame,
  FlaskConical, FlipHorizontal2, FlipVertical2, Flower2, FolderArchive, FolderDown, FolderLock, FolderOpen, FolderTree, Footprints,
  Frame, Fuel, Gamepad2, Gauge, Gem, Ghost, Gift, GlassWater, Globe, Globe2, GraduationCap, Grid3x3,
  Hand, HandCoins, Hash, Headphones, Heart, HeartHandshake, HeartPulse, Heater, Hexagon, Highlighter,
  History, Hourglass, House, IdCard, Image as ImageIcon, ImagePlus, ImageUp, Images, IndentIncrease, Infinity,
  Info, Joystick, KeyRound, Keyboard, Landmark, Languages, Laptop, Laugh, Layers, LayoutDashboard,
  LayoutGrid, Leaf, Library, LifeBuoy, Lightbulb, Link, Link2, List, ListChecks, ListFilter, ListOrdered,
  ListPlus, ListRestart, ListTodo, LoaderCircle, Lock, LockOpen, LogIn, Luggage, Map as MapIcon, MapPin, Martini, Medal, Megaphone,
  Maximize2, Menu, Merge, MessageCircle, MessageSquare, Mic, Microscope, Milk, Minimize2, Minus, Monitor, Moon, MoonStar,
  MoreHorizontal, Mountain, MousePointer2, Move, Music, Music2, Navigation, Newspaper, NotebookPen,
  NotebookText, Nut, Orbit, Package, PackageCheck, PackageOpen, PackageX, PaintBucket, Paintbrush, Palette,
  PanelLeft, PartyPopper, PawPrint, Pause, PenLine, Pencil, PencilLine, Pentagon, Percent, PersonStanding, Pi, PiggyBank, Pilcrow,
  Pill, Pin, Pipette, Pizza, Plane, Play, Plug, PlugZap, Plus, Podcast, Power, Printer, QrCode, Quote,
  Radical, Radio, Recycle, Receipt, ReceiptText, RefreshCw, Regex, Repeat, Replace, Rocket, RotateCcw,
  RotateCw, Route, Router, Ruler, Salad, Save, Scale, Scan, ScanBarcode, ScanLine, ScanText, Scissors,
  School, Search, SearchCheck, Send, Server, Settings, Settings2, Shapes, Shirt, Shield, ShieldAlert, ShieldCheck,
  ShieldX, ShoppingBag, ShoppingCart, Shuffle, Signature, Siren, SlidersHorizontal, Smartphone, Smile,
  Snowflake, Soup, Spade, Sparkles, SprayCan, Sprout, Square, SquareDashed, SquareFunction, SquareKanban,
  SquarePen, Stamp, Star, StarHalf, Stethoscope, Sticker, Store, Sun, Sunrise, Sunset, SwatchBook, Swords,
  Tablet, Tag, Tags, Target, Tent, Terminal, Thermometer, ThermometerSun, ThumbsUp, Ticket, Timer, TimerReset,
  Trash2, TreePalm, TrendingDown, TrendingUp, Triangle, TriangleAlert, Trophy, Truck, Tv, Type, Umbrella,
  Underline, Unlink, Unlock, Upload, User, UserCheck, UserPlus, UserRound, Users, Utensils, UtensilsCrossed,
  VenetianMask, Video, Wallet, Wallpaper, Warehouse, WashingMachine, Wheat, Wifi, Wind, Wine, X, Zap,
} from 'lucide';

const ICONS = {
  Activity, AirVent, AlarmClock, AlignCenter, AlignLeft, AlignRight, Apple, ArrowDown, ArrowDownUp,
  ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, ArrowUpDown, ArrowUpNarrowWide, ArrowUpRight, ArrowDownWideNarrow,
  AtSign, Atom, Award, Baby, Backpack, BadgeEuro, BadgePercent, Ban, Banknote, Barcode, Battery,
  BatteryCharging, BedDouble, Beer, Bell, BellRing, Bike, Binary, Bold, BookA, BookOpen,
  BookOpenCheck, Bookmark, Box, Boxes, Braces, Brackets, Brain, Briefcase, Brush, Bug, Bus, Cake,
  Calculator, CalendarCheck, CalendarClock, CalendarDays, CalendarPlus, CalendarRange, Camera, Candy,
  Car, Carrot, CaseLower, CaseUpper, Cat, ChartBar, ChartColumn, ChartLine, ChartPie, ChartSpline,
  Check, CheckCheck, ChefHat, Cherry, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle,
  CircleAlert, CircleCheck, CircleDot, CircleHelp, CircleMinus, CirclePlus, CircleX, Clapperboard,
  ClipboardCheck, ClipboardCopy, ClipboardList, Clock, Cloud, CloudDownload, CloudDrizzle, CloudFog, CloudLightning, CloudOff,
  CloudRain, CloudSnow, CloudSun, Clover, Code, CodeXml, Coffee, Coins, Combine, Compass, Component,
  Cone, Contact, Contrast, Cookie, CookingPot, Copy, CreditCard, Crop, Crosshair, Crown, Cylinder,
  Database, Dice1, Dice2, Dice3, Dice4, Dice5, Dice6, Dices, Download, DraftingCompass, Drama, Droplets,
  Dumbbell, Earth, Egg, Ellipsis, Eraser, Euro, ExternalLink, Eye, EyeOff, Fan, Feather, FileArchive,
  FileCheck, FileClock, FileCode, FileDown, FileImage, FileJson, FileMinus, FilePenLine, FilePlus,
  FileLock, FileLock2, FileSearch, FileSpreadsheet, FileText, FileType, FileUp, FileWarning, Files, Film, Filter, Fingerprint, Fish, Flame,
  FlaskConical, FlipHorizontal2, FlipVertical2, Flower2, FolderArchive, FolderDown, FolderLock, FolderOpen, FolderTree, Footprints,
  Frame, Fuel, Gamepad2, Gauge, Gem, Ghost, Gift, GlassWater, Globe, Globe2, GraduationCap, Grid3x3,
  Hand, HandCoins, Hash, Headphones, Heart, HeartHandshake, HeartPulse, Heater, Hexagon, Highlighter,
  History, Hourglass, House, IdCard, Image: ImageIcon, ImagePlus, ImageUp, Images, IndentIncrease, Infinity,
  Info, Joystick, KeyRound, Keyboard, Landmark, Languages, Laptop, Laugh, Layers, LayoutDashboard,
  LayoutGrid, Leaf, Library, LifeBuoy, Lightbulb, Link, Link2, List, ListChecks, ListFilter, ListOrdered,
  ListPlus, ListRestart, ListTodo, LoaderCircle, Lock, LockOpen, LogIn, Luggage, Map: MapIcon, MapPin, Martini, Medal, Megaphone,
  Maximize2, Menu, Merge, MessageCircle, MessageSquare, Mic, Microscope, Milk, Minimize2, Minus, Monitor, Moon, MoonStar,
  MoreHorizontal, Mountain, MousePointer2, Move, Music, Music2, Navigation, Newspaper, NotebookPen,
  NotebookText, Nut, Orbit, Package, PackageCheck, PackageOpen, PackageX, PaintBucket, Paintbrush, Palette,
  PanelLeft, PartyPopper, PawPrint, Pause, PenLine, Pencil, PencilLine, Pentagon, Percent, PersonStanding, Pi, PiggyBank, Pilcrow,
  Pill, Pin, Pipette, Pizza, Plane, Play, Plug, PlugZap, Plus, Podcast, Power, Printer, QrCode, Quote,
  Radical, Radio, Recycle, Receipt, ReceiptText, RefreshCw, Regex, Repeat, Replace, Rocket, RotateCcw,
  RotateCw, Route, Router, Ruler, Salad, Save, Scale, Scan, ScanBarcode, ScanLine, ScanText, Scissors,
  School, Search, SearchCheck, Send, Server, Settings, Settings2, Shapes, Shirt, Shield, ShieldAlert, ShieldCheck,
  ShieldX, ShoppingBag, ShoppingCart, Shuffle, Signature, Siren, SlidersHorizontal, Smartphone, Smile,
  Snowflake, Soup, Spade, Sparkles, SprayCan, Sprout, Square, SquareDashed, SquareFunction, SquareKanban,
  SquarePen, Stamp, Star, StarHalf, Stethoscope, Sticker, Store, Sun, Sunrise, Sunset, SwatchBook, Swords,
  Tablet, Tag, Tags, Target, Tent, Terminal, Thermometer, ThermometerSun, ThumbsUp, Ticket, Timer, TimerReset,
  Trash2, TreePalm, TrendingDown, TrendingUp, Triangle, TriangleAlert, Trophy, Truck, Tv, Type, Umbrella,
  Underline, Unlink, Unlock, Upload, User, UserCheck, UserPlus, UserRound, Users, Utensils, UtensilsCrossed,
  VenetianMask, Video, Wallet, Wallpaper, Warehouse, WashingMachine, Wheat, Wifi, Wind, Wine, X, Zap,
};

/** Bouton d’icône « Copier le résultat » des cartes de résultat. */
export const copyButton = (id) =>
  `<button type="button" class="result-copy" id="${id}" aria-label="Copier le résultat" title="Copier le résultat">${icon('Copy')}</button>`;

/** Lignes du tableau récapitulatif sous un résultat. */
export const breakdownRows = (rows) =>
  rows
    .map(
      ([label, value, strong = false]) =>
        `<div class="breakdown__row${strong ? ' is-strong' : ''}"><span>${escapeHtml(label)}</span><strong>${value}</strong></div>`,
    )
    .join('');

const escapeAttr = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function renderIconNode([tag, attrs, children]) {
  const attrText = Object.entries(attrs || {})
    .map(([key, value]) => `${key}="${escapeAttr(value)}"`)
    .join(' ');
  if (children?.length) {
    return `<${tag} ${attrText}>${children.map(renderIconNode).join('')}</${tag}>`;
  }
  return `<${tag} ${attrText} />`;
}

/** Renvoie une icône Lucide en SVG (chaîne HTML). */
export function icon(name, className = '') {
  const node = ICONS[name] || CircleHelp;
  const inner = node.map(renderIconNode).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon ${className}" aria-hidden="true" focusable="false">${inner}</svg>`;
}

/** Remplace les balises [data-icon] du HTML statique par leur SVG. */
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((placeholder) => {
    const wrapper = document.createElement('span');
    wrapper.innerHTML = icon(placeholder.dataset.icon, placeholder.className || '');
    const svg = wrapper.firstElementChild;
    placeholder.replaceWith(svg);
  });
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Lit un nombre saisi à la française (virgule ou point). */
export function num(value) {
  if (typeof value === 'number') return value;
  const cleaned = String(value ?? '').trim().replace(/[\s\u00A0\u202F]/g, '').replace(',', '.');
  if (cleaned === '') return NaN;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : NaN;
}

const nfCache = new Map();
function numberFormatter(decimals, minDecimals) {
  const key = `${decimals}:${minDecimals}`;
  if (!nfCache.has(key)) {
    nfCache.set(
      key,
      new Intl.NumberFormat('fr-FR', {
        minimumFractionDigits: minDecimals,
        maximumFractionDigits: decimals,
      }),
    );
  }
  return nfCache.get(key);
}

export function fmt(value, decimals = 2) {
  if (!Number.isFinite(value)) return '—';
  return numberFormatter(decimals, decimals).format(value);
}

export function fmtFlex(value, maxDecimals = 2) {
  if (!Number.isFinite(value)) return '—';
  return numberFormatter(maxDecimals, 0).format(value);
}

export function money(value) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function signed(value, decimals = 2) {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${fmt(value, decimals)}`;
}

export function debounce(fn, delay = 150) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function segHTML(label, items, active) {
  return `<div class="seg" role="group" aria-label="${escapeAttr(label)}">
    ${items
      .map(
        (item) =>
          `<button type="button" class="seg__btn${item.value === active ? ' is-active' : ''}" aria-pressed="${item.value === active}" data-tab="${escapeAttr(item.value)}">${escapeHtml(item.label)}</button>`,
      )
      .join('')}
  </div>`;
}

export function bindTabs(root, onChange) {
  const buttons = [...root.querySelectorAll('.seg__btn[data-tab]')];
  const select = (value, emit = true) => {
    buttons.forEach((btn) => {
      const active = btn.dataset.tab === value;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (emit && onChange) onChange(value);
  };
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => select(btn.dataset.tab, true));
  });
  return { select };
}

export function optionsHTML(items, selected, { valueKey = 'id', labelKey = 'label' } = {}) {
  return items
    .map((item) => {
      const value = typeof item === 'string' ? item : item[valueKey];
      const label = typeof item === 'string' ? item : item[labelKey];
      return `<option value="${escapeAttr(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');
}

/* --------------------------------- Toast -------------------------------- */

let toastTimer;
export function showToast(message) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2400);
}

/* -------------------------------- Copie --------------------------------- */

export async function copyText(text, button = null) {
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
  }

  if (button) {
    if (!button.dataset.idleHtml) {
      button.dataset.idleHtml = button.innerHTML;
      button.dataset.idleLabel = button.getAttribute('aria-label') || '';
    }
    // Les boutons ronds ne contiennent qu’une icône : on échange l’icône, sans texte qui déborde.
    const iconOnly = button.classList.contains('result-copy') || button.textContent.trim() === '';
    button.classList.add('is-copied');
    button.innerHTML = iconOnly ? icon('Check') : `${icon('Check')}<span>Copié !</span>`;
    if (iconOnly) button.setAttribute('aria-label', 'Résultat copié');
    clearTimeout(button._copyTimer);
    button._copyTimer = setTimeout(() => {
      button.innerHTML = button.dataset.idleHtml;
      if (iconOnly && button.dataset.idleLabel) button.setAttribute('aria-label', button.dataset.idleLabel);
      button.classList.remove('is-copied');
    }, 1800);
  }
  showToast(copied ? 'Copié dans le presse-papiers' : 'Copie impossible sur cet appareil');
  return copied;
}

/* ------------------------------ Formatage FR ---------------------------- */

export function capitalizeFirst(text) {
  if (!text) return '';
  return text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1);
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${fmt(bytes / 1024, 0)} Ko`;
  return `${fmt(bytes / (1024 * 1024), 2)} Mo`;
}
