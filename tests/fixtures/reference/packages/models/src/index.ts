export interface Product {
  id: string;
  name: string;
  price: number;
}

export interface ProductSelection {
  product: Product;
}

export const products: Product[] = [
  {id: 'cup', name: 'Stoneware cup', price: 18},
  {id: 'book', name: 'Field notebook', price: 12},
  {id: 'bag', name: 'Canvas bag', price: 24},
];
