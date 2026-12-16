import type { SellerListing } from "./market-seller-listings";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildSellerListingsCsv(
  rows: readonly SellerListing[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["리스팅 ID", "판매자 ID", "판매자명", "제목", "종류", "포인트 가격(P)", "상태", "등록 시각"]
    : ["Listing ID", "Seller ID", "Seller Name", "Title", "Kind", "Point Price(P)", "Status", "Created At"];
  const body = rows.map((item) =>
    [
      item.id,
      item.sellerId,
      item.sellerName,
      item.title,
      item.kind,
      item.pointPrice,
      item.status,
      item.createdAt,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
