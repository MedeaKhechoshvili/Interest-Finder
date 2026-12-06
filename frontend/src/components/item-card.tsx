"use client";

import Link from "next/link";
import { useState } from "react";
import type { ReactNode } from "react";
import { BookOpen, Film, MapPin, Music } from "lucide-react";
import {
  categoryLabel,
  itemHref,
  itemSubtitle,
  providerRatingText,
} from "@/lib/catalog";
import type { CatalogItem, Category } from "@/lib/catalog";
import { imageSizeStyle, readImageSize } from "@/lib/image-shape";
import type { ImageSize } from "@/lib/image-shape";
import "./item-card.css";

interface ItemCardProps {
  item: CatalogItem;
  // optional controls such as the shared save button
  actions?: ReactNode;
  // the bookmark sits in the corner, outside the card link
  bookmark?: ReactNode;
  // the first cards on a page can load their images right away
  eagerImage?: boolean;
  // a detail link that remembers where the card was shown
  href?: string;
}

const placeholderIcons: Record<Category, typeof Film> = {
  movies: Film,
  books: BookOpen,
  music: Music,
  attractions: MapPin,
};

export default function ItemCard(props: ItemCardProps) {
  const item = props.item;
  const [imageFailed, setImageFailed] = useState(false);
  // the real proportions decide how each discover view frames the image
  const [imageSize, setImageSize] = useState<ImageSize | null>(null);
  const subtitle = itemSubtitle(item);
  const rating = providerRatingText(item);
  const PlaceholderIcon = placeholderIcons[item.category];

  let image = (
    <div className="item-card-placeholder" data-testid="image-placeholder">
      <PlaceholderIcon aria-hidden="true" />
      <span>No image available</span>
    </div>
  );

  const hasImage = Boolean(item.image_url) && !imageFailed;
  let shape = "none";

  if (hasImage) {
    shape = imageSize ? imageSize.shape : "loading";
  }

  if (item.image_url && hasImage) {
    // a soft copy of a tall landmark fills the space around it in wide frames
    let backdrop = null;

    if (item.category === "attractions" && shape === "portrait") {
      backdrop = (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="item-card-backdrop" src={item.image_url} alt="" />
      );
    }

    image = (
      <>
        {backdrop}
        {/* provider images come from many hosts, so a plain img is used */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.image_url}
          alt=""
          loading={props.eagerImage ? "eager" : "lazy"}
          onLoad={function (event) {
            setImageSize(readImageSize(event.currentTarget));
          }}
          onError={function () {
            setImageFailed(true);
          }}
        />
      </>
    );
  }

  let actions = null;

  if (props.actions) {
    actions = <div className="item-card-actions">{props.actions}</div>;
  }

  return (
    <article className="item-card">
      <div
        className="item-card-image"
        data-category={item.category}
        data-shape={shape}
        style={imageSizeStyle(imageSize)}
      >
        {image}
      </div>
      <div className="item-card-body">
        <span className="item-card-category">
          {categoryLabel(item.category)}
        </span>
        <h3 className="item-card-title">
          <Link href={props.href ?? itemHref(item)} className="item-card-link">
            {item.title}
          </Link>
        </h3>
        {subtitle ? <p className="item-card-subtitle">{subtitle}</p> : null}
        {rating ? <p className="item-card-rating">{rating}</p> : null}
        {item.description ? (
          <p className="item-card-description">{item.description}</p>
        ) : null}
        {actions}
      </div>
      {props.bookmark ? (
        <div className="item-card-bookmark">{props.bookmark}</div>
      ) : null}
    </article>
  );
}
