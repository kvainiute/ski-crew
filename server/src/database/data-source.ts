import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../config/env';
import { databaseOptions } from './database-options';

export default new DataSource(databaseOptions(loadEnv()));
