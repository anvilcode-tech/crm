// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Catalog', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Products: S = { name: 'Products', render: () => <AppPage path="/app/inventory" /> }
export const Product: S = { name: 'Product', render: () => <AppPage path={async () => `/app/inventory/${await firstId('/products')}`} /> }
export const NewProduct: S = { name: 'New product', render: () => <AppPage path="/app/inventory/new" /> }
export const EditProduct: S = { name: 'Edit product', render: () => <AppPage path={async () => `/app/inventory/${await firstId('/products')}/edit`} /> }
export const PriceBooks: S = { name: 'Price books', render: () => <AppPage path="/app/price-books" /> }
export const PriceBook: S = { name: 'Price book', render: () => <AppPage path={async () => `/app/price-books/${await firstId('/price-books')}`} /> }
export const NewPriceBook: S = { name: 'New price book', render: () => <AppPage path="/app/price-books/new" /> }
export const EditPriceBook: S = { name: 'Edit price book', render: () => <AppPage path={async () => `/app/price-books/${await firstId('/price-books')}/edit`} /> }
