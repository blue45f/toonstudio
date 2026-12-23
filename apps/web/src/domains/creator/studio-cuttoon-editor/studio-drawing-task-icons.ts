import {
  Activity, AppWindow, Brush, Cpu, Download, Eye, Files, Hand, History, Images, Layers, LayoutGrid, LayoutPanelLeft, MessageCircle, Monitor,
  PaintBucket, PersonStanding, Search, SlidersHorizontal, Smartphone, Users, Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/** 원고 도구 목록의 줄마다 제 뜻에 맞는 그림. 여기 없는 줄은 분류 도식으로 돌아간다. */
export const STUDIO_DRAWING_TASK_ICONS: Readonly<Record<string, LucideIcon>> = {
  pages: Files,
  preview: Eye,
  layers: Layers,
  assets: Images,
  history: History,
  brush: Brush,
  fill: PaintBucket,
  cut: LayoutPanelLeft,
  bubble: MessageCircle,
  character3d: PersonStanding,
  all: LayoutGrid,
  expanded: SlidersHorizontal,
  search: Search,
  export: Download,
  team: Users,
  windows: AppWindow,
  view: Monitor,
  help: Hand,
  device: Smartphone,
  engine: Cpu,
  status: Wrench,
  session: Activity,
};
