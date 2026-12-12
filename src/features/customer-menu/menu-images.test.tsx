import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildCustomerMenu } from '@/test/factories/customer';
import { CustomerMenuView } from './components/CustomerMenuView';
import { CustomerMenuSchema } from './schemas';

/* Images 2B (A-3): the customer menu shows an item's image when the backend sends one. */

const IMAGE = {
  url: 'http://media.test/media/0123456789abcdef0123456789abcdef',
  width: 800,
  height: 600,
  content_type: 'image/webp',
};

function menuWithImage() {
  const wire = buildCustomerMenu();
  const [dal] = wire.data.categories[0]?.items ?? [];
  if (dal) Object.assign(dal, { image_ref: '0123456789abcdef0123456789abcdef', image: IMAGE });
  return CustomerMenuSchema.parse(wire);
}

describe('customer menu images', () => {
  it('renders a lazy image with its intrinsic size and alt text', () => {
    render(<CustomerMenuView menu={menuWithImage()} />);
    const image = screen.getByRole('img', { name: 'Photo of Dal Makhani' });
    expect(image).toHaveAttribute('src', IMAGE.url);
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('width', '800');
    expect(image).toHaveAttribute('height', '600');
  });

  it('renders no image, and no placeholder, for an item without one', () => {
    render(<CustomerMenuView menu={CustomerMenuSchema.parse(buildCustomerMenu())} />);
    expect(screen.getByText('Dal Makhani')).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('refuses an image without a url (a contract error, not a broken image)', () => {
    const wire = buildCustomerMenu();
    Object.assign(wire.data.uncategorized[0] ?? {}, {
      image_ref: 'x'.repeat(32),
      image: { width: 1, height: 1 },
    });
    expect(CustomerMenuSchema.safeParse(wire).success).toBe(false);
  });
});
