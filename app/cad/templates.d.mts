export type TemplateParam = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
};

export type Template = {
  id: string;
  name: string;
  title: string;
  blurb: string;
  notes: string;
  params: TemplateParam[];
  code: string;
};

export const TEMPLATES: Template[];