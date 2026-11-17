import { CategoryView, categoryMetadata } from '../_storefront/CategoryView';

export const generateMetadata = () => categoryMetadata('gia-dung');

export default function GiaDungPage() {
  return <CategoryView categoryKey="gia-dung" />;
}
