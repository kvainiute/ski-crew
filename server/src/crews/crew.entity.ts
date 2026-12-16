import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Member } from './member.entity';

@Entity({ name: 'crew' })
export class Crew {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ name: 'join_code', type: 'char', length: 6, unique: true })
  joinCode!: string;

  @Column({ name: 'owner_token_hash', type: 'char', length: 64, unique: true })
  ownerTokenHash!: string;

  @Column({ type: 'boolean', default: false })
  locked!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @OneToMany(() => Member, (member) => member.crew)
  members!: Member[];
}
