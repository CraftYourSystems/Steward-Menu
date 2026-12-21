import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('removes a photo that fails to load: the row becomes a text-only row', () => {
    render(<CustomerMenuView menu={menuWithImage()} renderAction={() => <button>Add</button>} />);
    fireEvent.error(screen.getByRole('img', { name: 'Photo of Dal Makhani' }));
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('Dal Makhani')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Add' })).toHaveLength(3);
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

  // Rendered geometry (the photo's size and crop, the 112px column, mobile width)
  // is asserted in a real browser: e2e/customer-mobile.spec.ts.
  it('builds every row the same way, and each cart control still works', async () => {
    const added: string[] = [];
    render(
      <CustomerMenuView
        menu={menuWithImage()}
        renderAction={(item) => (
          <button onClick={() => added.push(item.name)}>Add {item.name}</button>
        )}
      />,
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const add = within(row).getByRole('button', { name: /^Add / });
      // Name, then time (when there is one), then the price: in that order within the row.
      const texts = [...row.querySelectorAll('p')].map((p) => p.textContent ?? '');
      expect(texts.at(-1)).toMatch(/₹/);
      expect(texts[0]).toBe(add.textContent?.replace('Add ', ''));
      // The image, when present, comes before the control and is not inside the text block.
      const image = within(row).queryByRole('img');
      if (image) {
        expect(image.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(within(row).getByText(/₹/).parentElement).not.toContainElement(image);
      }
    }
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add Dal Makhani' }));
    await user.click(screen.getByRole('button', { name: 'Add Paneer Tikka' }));
    expect(added).toEqual(['Dal Makhani', 'Paneer Tikka']);
  });
});
