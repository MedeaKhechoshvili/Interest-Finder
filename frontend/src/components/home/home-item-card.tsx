"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ImageOff, Star } from "lucide-react";
import BookmarkButton from "@/components/bookmark-button";
import { Card } from "@/components/ui/card";
import {
  getCategoryLabel,
  getHomeImageUrl,
  getHomeMetadata,
  getHomeRating,
  getItemPath,
} from "@/lib/home";
import type { HomeItem } from "@/lib/home";
import { imageSizeStyle, readImageSize } from "@/lib/image-shape";
import type { ImageSize } from "@/lib/image-shape";

interface HomeItemCardProps {
  item: HomeItem;
  // true when the signed in user already has this item in My Lists
  saved?: boolean;
  // why a recommended item was suggested
  reason?: string;
  // lets home refresh recommendations after a save
  onSaved?: () => void;
  // horizontal cards put the artwork beside the text
  layout?: "stacked" | "horizontal";
  // a detail link that remembers where the card was shown
  href?: string;
}

export default function HomeItemCard(props: HomeItemCardProps) {
  const item = props.item;
  const imageUrl = getHomeImageUrl(item.image_url);
  const [failedImage, setFailedImage] = useState("");
  const [imageSize, setImageSize] = useState<{
    src: string;
    size: ImageSize;
  } | null>(null);
  const horizontal = props.layout === "horizontal";
  let loadedSize = null;
  let shape = "none";
  if (imageUrl && failedImage !== imageUrl) {
    shape = "loading";
    if (imageSize && imageSize.src === imageUrl) {
      loadedSize = imageSize.size;
      shape = loadedSize.shape;
    }
  }
  const path = props.href ?? getItemPath(item);
  const rating = getHomeRating(item);
  let artwork = (
    <div
      className="home-image-fallback"
      role="img"
      aria-label={"No image available for " + item.title}
    >
      <ImageOff aria-hidden="true" />
      <span>Image unavailable</span>
    </div>
  );
  if (imageUrl && failedImage !== imageUrl) {
    artwork = (
      <img
        src={imageUrl}
        alt={item.title + " artwork"}
        width={600}
        height={440}
        loading="lazy"
        onLoad={function (event) {
          const size = readImageSize(event.currentTarget);
          if (size) {
            setImageSize({ src: imageUrl, size: size });
          }
        }}
        onError={function () {
          setFailedImage(imageUrl);
        }}
      />
    );
  }

  let ratingContent = <span className="home-no-rating">Not rated yet</span>;
  if (rating) {
    // one star and the score with its scale, so every source reads the same way
    ratingContent = (
      <span
        className="home-rating"
        aria-label={
          rating.source +
          " rating: " +
          rating.value.toFixed(1) +
          " out of " +
          rating.maximum
        }
        title={rating.source + " rating"}
      >
        <span className="home-rating-number">
          <Star aria-hidden="true" />
          {rating.value.toFixed(1)}
          <span>/{rating.maximum}</span>
        </span>
      </span>
    );
  }

  const bookmark = (
    <BookmarkButton
      item={item}
      saved={props.saved === true}
      onSaved={props.onSaved}
    />
  );
  let reason = null;
  if (props.reason) {
    reason = <p className="home-item-reason">{props.reason}</p>;
  }
  const bottom = (
    <div className="home-item-bottom">
      {ratingContent}
      <Link
        className="home-item-explore"
        href={path}
        aria-label={"Explore " + item.title}
      >
        Explore <ArrowRight aria-hidden="true" />
      </Link>
    </div>
  );

  if (horizontal) {
    return (
      <Card
        className="home-item-card home-item-card-horizontal"
        role="article"
        aria-label={item.title}
      >
        <div
          className="home-item-picture"
          data-shape={shape}
          style={imageSizeStyle(loadedSize)}
        >
          <Link href={path} aria-label={"View details for " + item.title}>
            {artwork}
          </Link>
        </div>
        <div className="home-item-body">
          {/* the bookmark gets its own corner, clear of the artwork and title */}
          <div className="home-item-top">
            <span className="home-category-label">
              {getCategoryLabel(item.category)}
            </span>
            {bookmark}
          </div>
          <h3>{item.title}</h3>
          <p className="home-item-metadata">{getHomeMetadata(item)}</p>
          {bottom}
        </div>
      </Card>
    );
  }

  return (
    <Card className="home-item-card" role="article" aria-label={item.title}>
      <div className="home-item-picture">
        <Link href={path} aria-label={"View details for " + item.title}>
          {artwork}
        </Link>
        {bookmark}
      </div>
      <div className="home-item-body">
        <div className="home-item-kicker">
          <span className="home-category-label">
            {getCategoryLabel(item.category)}
          </span>
          <span className="home-item-metadata">{getHomeMetadata(item)}</span>
        </div>
        <h3>
          <Link className="home-item-title-link" href={path}>
            {item.title}
          </Link>
        </h3>
        {reason}
        {bottom}
      </div>
    </Card>
  );
}
