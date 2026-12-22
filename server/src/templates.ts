import type { FieldType } from './content.js';

interface TemplateField {
  id: string;
  name: string;
  apiId: string;
  type: FieldType;
  required: boolean;
  helpText?: string;
  options?: string[];
  refType?: string;
  multiple?: boolean;
}

interface TemplateType {
  name: string;
  apiId: string;
  description: string;
  icon: string;
  displayField: string;
  fields: TemplateField[];
}

let n = 0;
const f = (name: string, apiId: string, type: FieldType, extra: Partial<TemplateField> = {}): TemplateField => ({
  id: `f${++n}`,
  name,
  apiId,
  type,
  required: false,
  ...extra,
});

export const TEMPLATES: Record<string, { name: string; description: string; types: TemplateType[] }> = {
  blog: {
    name: 'Editorial blog',
    description: 'Posts, authors and categories with rich text and SEO fields.',
    types: [
      {
        name: 'Author',
        apiId: 'author',
        description: 'People who write for the publication',
        icon: '✍️',
        displayField: 'name',
        fields: [
          f('Name', 'name', 'text', { required: true }),
          f('Role', 'role', 'text'),
          f('Bio', 'bio', 'longtext'),
          f('Avatar', 'avatar', 'media'),
        ],
      },
      {
        name: 'Category',
        apiId: 'category',
        description: 'Topics used to group posts',
        icon: '🏷️',
        displayField: 'title',
        fields: [f('Title', 'title', 'text', { required: true }), f('Slug', 'slug', 'slug', { required: true })],
      },
      {
        name: 'Post',
        apiId: 'post',
        description: 'Long-form articles',
        icon: '📰',
        displayField: 'title',
        fields: [
          f('Title', 'title', 'text', { required: true }),
          f('Slug', 'slug', 'slug', { required: true, helpText: 'URL path segment, e.g. my-first-post' }),
          f('Excerpt', 'excerpt', 'longtext', { helpText: 'Shown on cards and in search results' }),
          f('Body', 'body', 'richtext', { required: true }),
          f('Cover image', 'cover', 'media'),
          f('Author', 'author', 'reference', { refType: 'author' }),
          f('Categories', 'categories', 'reference', { refType: 'category', multiple: true }),
          f('Reading time (min)', 'readingTime', 'number'),
          f('Featured', 'featured', 'boolean'),
          f('Publish date', 'date', 'date'),
        ],
      },
    ],
  },
  marketing: {
    name: 'Marketing site',
    description: 'Landing pages, feature blocks, testimonials and announcements.',
    types: [
      {
        name: 'Landing page',
        apiId: 'landingPage',
        description: 'Campaign and product pages',
        icon: '🚀',
        displayField: 'title',
        fields: [
          f('Title', 'title', 'text', { required: true }),
          f('Slug', 'slug', 'slug', { required: true }),
          f('Headline', 'headline', 'text'),
          f('Body', 'body', 'richtext'),
          f('Hero image', 'hero', 'media'),
          f('Theme', 'theme', 'select', { options: ['light', 'dark', 'brand'] }),
          f('CTA label', 'ctaLabel', 'text'),
          f('Testimonials', 'testimonials', 'reference', { refType: 'testimonial', multiple: true }),
        ],
      },
      {
        name: 'Testimonial',
        apiId: 'testimonial',
        description: 'Customer quotes',
        icon: '💬',
        displayField: 'author',
        fields: [
          f('Quote', 'quote', 'longtext', { required: true }),
          f('Author', 'author', 'text', { required: true }),
          f('Company', 'company', 'text'),
          f('Rating', 'rating', 'number'),
        ],
      },
      {
        name: 'Announcement',
        apiId: 'announcement',
        description: 'Site-wide banners',
        icon: '📣',
        displayField: 'message',
        fields: [f('Message', 'message', 'text', { required: true }), f('Link', 'link', 'text'), f('Active', 'active', 'boolean')],
      },
    ],
  },
  docs: {
    name: 'Product docs',
    description: 'Documentation pages organised into sections.',
    types: [
      {
        name: 'Section',
        apiId: 'section',
        description: 'Top-level documentation groups',
        icon: '📚',
        displayField: 'title',
        fields: [f('Title', 'title', 'text', { required: true }), f('Order', 'order', 'number')],
      },
      {
        name: 'Doc page',
        apiId: 'docPage',
        description: 'Individual documentation articles',
        icon: '📄',
        displayField: 'title',
        fields: [
          f('Title', 'title', 'text', { required: true }),
          f('Slug', 'slug', 'slug', { required: true }),
          f('Content', 'content', 'richtext', { required: true }),
          f('Section', 'section', 'reference', { refType: 'section' }),
          f('Level', 'level', 'select', { options: ['beginner', 'intermediate', 'advanced'] }),
        ],
      },
    ],
  },
};
