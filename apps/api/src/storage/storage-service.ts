import { Readable } from 'node:stream'
import {
  BucketAlreadyOwnedByYou,
  BucketLocationConstraint,
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3'
import { z } from 'zod'
import type { StorageEnv } from '../config/storage-env.js'

const uuid = z.uuid()

export function storageKey(organizationId: string, objectId: string): string {
  return `organizations/${uuid.parse(organizationId).toLowerCase()}/${uuid.parse(objectId).toLowerCase()}`
}

export function createStorage(env: StorageEnv) {
  const bucket = env.S3_BUCKET
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
    forcePathStyle: true,
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 3000, socketTimeout: 10000 },
  })

  return {
    // HEAD and creation establish bucket availability only.
    async initializeBucket(): Promise<void> {
      const abortSignal = AbortSignal.timeout(10000)
      try {
        await client.send(new HeadBucketCommand({ Bucket: bucket }), {
          abortSignal,
        })
        return
      } catch (error) {
        if (
          !(error instanceof S3ServiceException) ||
          error.$metadata.httpStatusCode !== 404
        ) {
          throw error
        }
      }

      const location = Object.values(BucketLocationConstraint).find(
        (region) => region === env.S3_REGION,
      )
      if (env.S3_REGION !== 'us-east-1' && !location) {
        throw new Error('Unsupported region for bucket initialization')
      }
      try {
        await client.send(
          new CreateBucketCommand({
            Bucket: bucket,
            CreateBucketConfiguration:
              env.S3_REGION !== 'us-east-1' && location
                ? { LocationConstraint: location }
                : undefined,
          }),
          { abortSignal },
        )
      } catch (error) {
        // Another process may have created the bucket after the HEAD request.
        if (!(error instanceof BucketAlreadyOwnedByYou)) throw error
      }
    },

    async putObject(
      organizationId: string,
      objectId: string,
      body: Uint8Array,
      contentType = 'application/octet-stream',
    ) {
      const key = storageKey(organizationId, objectId)
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      )
      return key
    },

    async getObject(organizationId: string, objectId: string) {
      try {
        const { Body, ContentType, ContentLength } = await client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: storageKey(organizationId, objectId),
          }),
        )
        if (!(Body instanceof Readable)) {
          throw new Error('Storage returned no readable object body')
        }
        return {
          body: Body,
          contentType: ContentType,
          contentLength: ContentLength,
        }
      } catch (error) {
        if (error instanceof NoSuchKey) return undefined
        throw error
      }
    },

    async deleteObject(
      organizationId: string,
      objectId: string,
    ): Promise<void> {
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: storageKey(organizationId, objectId),
        }),
      )
    },

    close() {
      client.destroy()
    },
  }
}
