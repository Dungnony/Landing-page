import { CategoryView, categoryMetadata } from '../_storefront/CategoryView';

export const generateMetadata = () => categoryMetadata('food');

export default function FoodPage() {
  return <CategoryView categoryKey="food" />;
}
