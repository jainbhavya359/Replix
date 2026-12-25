import type { Row, Schema } from "@replix/core";

export const businessSchema = {
  customers: {
    fields: { name: "nonempty", city: "nonempty", vip: "boolean" },
    indexes: ["city"],
  },
  products: {
    fields: { name: "nonempty", pricePaise: "uint", stock: "uint" },
    indexes: ["stock"],
  },
} as const satisfies Schema;
export type Customer = Row<typeof businessSchema.customers>;
export type Product = Row<typeof businessSchema.products>;
export const sampleCustomers: Customer[] = [
  { id: "c-101", name: "Asha Rao", city: "Delhi", vip: true },
  { id: "c-102", name: "Kabir Sen", city: "Mumbai", vip: false },
  { id: "c-103", name: "Mira Das", city: "Delhi", vip: false },
  { id: "c-104", name: "Arjun Shah", city: "Pune", vip: true },
  { id: "c-105", name: "Tara Roy", city: "Bengaluru", vip: false },
];
export const sampleProducts: Product[] = [
  { id: "p-101", name: "Grid notebook", stock: 14, pricePaise: 14900 },
  { id: "p-102", name: "Canvas tote", stock: 6, pricePaise: 29900 },
  { id: "p-103", name: "Gel pen", stock: 0, pricePaise: 3500 },
];
