---
version: 1.1
updatedAt: 2026-12-24
title: "Designing YouTube"
description: "Converting a video whole took 16 seconds. Cut into 6 pieces and in parallel, 2.9. The path of a video: upload, conversion, pieces of 4 seconds and the player that changes the quality by itself."
difficulty: Advanced
readingTime: 5
tags:
  - Object Storage
  - CDN
  - Video Streaming
  - Scalability
  - Polyglot Persistence
prerequisites:
  - Object Storage and the Direct-Upload Pattern
  - CDN basics
related:
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Caching Strategies and CDNs"
    slug: caching-strategies-and-cdns
  - label: "Chunked Upload, Deduplication, and Delta Sync"
    slug: chunked-upload-deduplication-and-delta-sync
  - label: "Polyglot Persistence"
    slug: polyglot-persistence
---

## Overview

I converted a 1-minute video to 720p with `ffmpeg`, using one processor per task:

| How | Time |
|---|---|
| The whole video | 16.1 s |
| 6 pieces of 10 seconds, at the same time | **2.9 s** |

The result has the same 1,800 frames and almost the same size. This is the main idea of a video platform: **cut**. Cut to upload, to convert and to watch.

I ran the tests with ffmpeg 9 on a laptop, with a synthetic video.

## The Path of a Video

```mermaid
flowchart LR
    U["Phone"] -->|"straight, in pieces"| O[("Originals")]
    O --> C["Cut"]
    C --> W1["Convert piece 1"]
    C --> W2["Convert piece 2"]
    W1 --> P[("Ready pieces")]
    W2 --> P
    P --> N["CDN"]
    N --> V["Player"]
```

Your server handles only the data: title, author, state. The bytes of the video never pass through it: see [Direct Upload](object-storage-and-direct-upload).

## Converting

People send any format. You need several sizes in a format that everybody plays:

| | Typical rate | 1 hour |
|---|---|---|
| 1080p | 5 Mbit/s | 2.25 GB |
| 720p | 2.5 Mbit/s | 1.1 GB |
| 480p | 1 Mbit/s | 450 MB |
| 240p | 0.3 Mbit/s | 135 MB |

It is the most expensive part in processing, and it can wait. Use a queue and cheap machines that can be interrupted: if one falls, only its piece is redone.

Release the video as soon as 480p is ready, and continue with the others.

Newer formats, such as AV1, use less network and take much longer to convert. It is worth it for the videos that many watch, and not for all.

## Watching

The player downloads a list (HLS or DASH) and then pieces of a few seconds. At each piece it can change the quality, according to the network:

```bash
ffmpeg -i original.mp4 -vf scale=-2:720 -c:v libx264 -crf 23 -c:a aac \
  -force_key_frames 'expr:gte(t,n_forced*4)' \
  -f hls -hls_time 4 -hls_playlist_type vod 720p.m3u8
```

The line `-force_key_frames` matters. A piece can only start at a complete frame. Without it, I asked for pieces of 4 seconds and received pieces of **8.3**. With it, exactly 4. All the qualities need to be cut at the same instants, or the change jumps.

Shorter pieces start sooner and change faster, and make more requests and compress worse. 2 to 6 seconds is common.

## If It Is Just One File

For a short video on a page, an MP4 is enough, with one care. The index of the file is written **at the end**: in mine, at byte 10,714,043 of 10,735,558. The browser needs it to start. With `-movflags +faststart`, it goes to byte 36.

## The Bill

1 million views of 10 minutes in 720p is about 190 TB of network. At 0.02 dollars per GB, **3,750 dollars**. The storage of the same video costs cents.

Therefore the network is the bill, and not the disk. The popular videos stay in the CDN. The ones that almost nobody watches can come from a cheaper storage, with fewer qualities.

## Before Publishing

- **Convert in an isolated environment**, without network and with limits. The file comes from strangers, and video programs have already had many flaws.
- **Check the content**: copyright and violence, with automatic analysis and people.
- **Views**: approximate and later. Nobody needs the exact number at the moment.

## Trade-offs

- **Converting everything**: any device plays it, and costs even for those that nobody watches.
- **Converting on the first view**: saves, and the first person waits.
- **A ready service** (Mux, Cloudflare Stream) costs more per minute, and saves you this whole lesson.

## Interview Questions

- Why does cutting speed up the conversion?
- What happens if the qualities are cut at different instants?
- Why does an MP4 take long to start in the browser?
- What weighs more in the bill: storing or sending?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 14, "Design YouTube"](https://bytebytego.com)
- [IETF — RFC 8216, "HTTP Live Streaming"](https://datatracker.ietf.org/doc/html/rfc8216)
- [Huang et al. — "SVE: Distributed Video Processing at Facebook Scale" (SOSP 2017)](https://www.cs.princeton.edu/~wlloyd/papers/sve-sosp17.pdf)
- [Netflix Technology Blog — "Content Popularity for Open Connect"](https://netflixtechblog.com/content-popularity-for-open-connect-b86d56f613b)
